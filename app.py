"""GlucoNote Web – serveur Flask local (pages + API SQLite).

Flask ne fait PAS d'appel IA : Firebase AI Logic est appelé depuis le navigateur (static/ai.js).
Tous les chiffres et toutes les alertes sont calculés ici, de façon déterministe.
"""
import csv
import io
import math
import mimetypes
import random
import statistics
from datetime import datetime, timedelta

from flask import Flask, Response, jsonify, render_template, request

import database

# Sous Windows, le registre peut renvoyer text/plain pour .js : les modules ES seraient bloqués.
mimetypes.add_type("application/javascript", ".js")
mimetypes.add_type("text/css", ".css")

app = Flask(__name__)

# --- Règles fixes (jamais décidées par l'IA) -------------------------------------------------
VALUE_MIN = 0.2
VALUE_MAX = 6.0
LOW_THRESHOLD = 0.70   # < 0,70 g/L  -> alerte basse
HIGH_THRESHOLD = 3.00  # > 3,00 g/L  -> alerte haute
FMT = "%Y-%m-%dT%H:%M"

CONTEXTS = {
    "a_jeun": "À jeun",
    "avant_repas": "Avant repas",
    "apres_repas": "Après repas",
    "coucher": "Coucher",
    "autre": "Autre",
}
NOTE_MAX = 300
SLOTS = ["Matin", "Midi", "Après-midi", "Soir / nuit"]
WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"]


def alert_level(value):
    if value < LOW_THRESHOLD:
        return "low"
    if value > HIGH_THRESHOLD:
        return "high"
    return None


def alert_for(value):
    level = alert_level(value)
    if level == "low":
        return {
            "level": "low",
            "title": "Alerte : glycémie basse",
            "message": (
                "Cette valeur est inférieure à 0,70 g/L. Contactez rapidement un professionnel de santé "
                "selon les consignes qu'il vous a données ; en cas de malaise ou de doute, appelez les "
                "urgences. GlucoNote ne donne aucun conseil de traitement."
            ),
        }
    if level == "high":
        return {
            "level": "high",
            "title": "Alerte : glycémie élevée",
            "message": (
                "Cette valeur est supérieure à 3,00 g/L. Contactez un professionnel de santé selon votre "
                "situation ; en cas de symptômes ou de doute, appelez les urgences. GlucoNote ne donne "
                "aucun conseil de traitement."
            ),
        }
    return None


class ValidationError(Exception):
    def __init__(self, message, field=None):
        super().__init__(message)
        self.message = message
        self.field = field


def parse_value(raw):
    if raw is None or str(raw).strip() == "":
        raise ValidationError("Indiquez une glycémie en g/L.", "value")
    try:
        value = float(str(raw).strip().replace(",", "."))
    except ValueError:
        raise ValidationError("La glycémie doit être un nombre (ex. 1,10).", "value")
    if math.isnan(value) or math.isinf(value):
        raise ValidationError("La glycémie doit être un nombre (ex. 1,10).", "value")
    if not (VALUE_MIN <= value <= VALUE_MAX):
        raise ValidationError("La glycémie doit être comprise entre 0,2 et 6,0 g/L.", "value")
    return round(value, 2)


def parse_datetime(raw):
    if not raw:
        raise ValidationError("Indiquez la date et l'heure de la mesure.", "measured_at")
    try:
        dt = datetime.fromisoformat(str(raw).strip())
    except ValueError:
        raise ValidationError("Date/heure invalide.", "measured_at")
    return dt.strftime(FMT)


def parse_measure(payload):
    if not isinstance(payload, dict):
        raise ValidationError("Requête invalide.")
    value = parse_value(payload.get("value"))
    context = payload.get("context")
    if context not in CONTEXTS:
        raise ValidationError("Choisissez un contexte dans la liste.", "context")
    measured_at = parse_datetime(payload.get("measured_at"))
    note = (payload.get("note") or "").strip()
    if len(note) > NOTE_MAX:
        raise ValidationError(f"La note ne doit pas dépasser {NOTE_MAX} caractères.", "note")
    return value, context, measured_at, note


def public_measure(row):
    return {
        "id": row["id"],
        "value": row["value"],
        "context": row["context"],
        "context_label": CONTEXTS.get(row["context"], row["context"]),
        "measured_at": row["measured_at"],
        "note": row["note"],
        "alert": alert_level(row["value"]),
        "demo": bool(row["demo"]),
    }


def int_arg(name, default=None, lo=1, hi=365):
    raw = request.args.get(name)
    if raw in (None, "", "all"):
        return default
    try:
        return max(lo, min(int(raw), hi))
    except ValueError:
        return default


def since_for(days):
    return (datetime.now() - timedelta(days=days)).strftime(FMT) if days else None


@app.context_processor
def inject_constants():
    return {"LOW": LOW_THRESHOLD, "HIGH": HIGH_THRESHOLD, "VMIN": VALUE_MIN, "VMAX": VALUE_MAX}


# --- Pages ----------------------------------------------------------------------------------
@app.get("/")
def page_home():
    return render_template("dashboard.html", active="home")


@app.get("/ajouter")
def page_add():
    return render_template("add.html", active="add", contexts=CONTEXTS)


@app.get("/historique")
def page_history():
    return render_template("history.html", active="history", contexts=CONTEXTS)


@app.get("/courbes")
def page_curves():
    return render_template("curves.html", active="curves")


@app.get("/assistant")
def page_assistant():
    return render_template("assistant.html", active="assistant")


@app.get("/parametres")
def page_settings():
    return render_template("settings.html", active="settings")


# --- API : mesures --------------------------------------------------------------------------
@app.get("/api/measures")
def api_list():
    context = request.args.get("context")
    if context and context not in CONTEXTS:
        return jsonify({"error": "Contexte inconnu."}), 400
    rows = database.list_measures(
        since=since_for(int_arg("days")), context=context or None, limit=int_arg("limit", None, 1, 1000)
    )
    measures = [public_measure(r) for r in rows]
    return jsonify({"measures": measures, "count": len(measures)})


@app.post("/api/measures")
def api_add():
    try:
        value, context, measured_at, note = parse_measure(request.get_json(silent=True))
    except ValidationError as err:
        return jsonify({"error": err.message, "field": err.field}), 400
    row = database.add_measure(value, context, measured_at, note)
    return jsonify({"measure": public_measure(row), "alert": alert_for(value)}), 201


@app.delete("/api/measures/<int:measure_id>")
def api_delete(measure_id):
    if not database.delete_measure(measure_id):
        return jsonify({"error": "Mesure introuvable."}), 404
    return jsonify({"deleted": measure_id})


# --- API : analyses (courbes, tableau de bord) ----------------------------------------------
def slot_of(hour):
    if 5 <= hour < 11:
        return 0
    if 11 <= hour < 15:
        return 1
    if 15 <= hour < 19:
        return 2
    return 3


def build_analytics(days):
    now = datetime.now()
    start = datetime.combine(now.date() - timedelta(days=days - 1), datetime.min.time())
    rows = list(reversed(database.list_measures(since=start.strftime(FMT))))  # chronologique
    everything = database.list_measures()  # pour la série de jours et la dernière mesure

    series = [
        {
            "t": r["measured_at"],
            "value": r["value"],
            "context": r["context"],
            "context_label": CONTEXTS.get(r["context"], r["context"]),
            "alert": alert_level(r["value"]),
        }
        for r in rows
    ]
    values = [r["value"] for r in rows]
    low = sum(1 for v in values if v < LOW_THRESHOLD)
    high = sum(1 for v in values if v > HIGH_THRESHOLD)
    n = len(values)

    # Série de jours consécutifs avec au moins une mesure (jusqu'à aujourd'hui ou hier).
    dates = {r["measured_at"][:10] for r in everything}
    day = now.date() if now.date().isoformat() in dates else now.date() - timedelta(days=1)
    streak = 0
    while day.isoformat() in dates:
        streak += 1
        day -= timedelta(days=1)

    latest = None
    if everything:
        row = everything[0]
        minutes = max(0, int((now - datetime.strptime(row["measured_at"], FMT)).total_seconds() // 60))
        latest = {**public_measure(row), "alert_info": alert_for(row["value"]), "minutes_ago": minutes}

    summary = {
        "count": n,
        "mean": round(sum(values) / n, 2) if n else None,
        "min": min(values) if n else None,
        "max": max(values) if n else None,
        "sd": round(statistics.stdev(values), 2) if n >= 2 else None,
        "low": low,
        "high": high,
        "between": n - low - high,
        "no_alert_pct": round(100 * (n - low - high) / n) if n else None,
        "streak_days": streak,
    }

    by_day = {}
    for r in rows:
        by_day.setdefault(r["measured_at"][:10], []).append(r["value"])
    daily = [
        {"date": d, "min": min(v), "max": max(v), "mean": round(sum(v) / len(v), 2), "count": len(v)}
        for d, v in sorted(by_day.items())
    ]

    by_context = []
    for key, label in CONTEXTS.items():
        vals = [r["value"] for r in rows if r["context"] == key]
        if vals:
            by_context.append({"key": key, "label": label, "mean": round(sum(vals) / len(vals), 2), "count": len(vals)})

    cells = [[[] for _ in SLOTS] for _ in WEEKDAYS]
    for r in rows:
        dt = datetime.strptime(r["measured_at"], FMT)
        cells[dt.weekday()][slot_of(dt.hour)].append(r["value"])
    heat = [
        [{"mean": round(sum(c) / len(c), 2), "count": len(c)} if c else None for c in row] for row in cells
    ]

    return {
        "period": {"days": days, "from": start.strftime(FMT), "to": now.strftime(FMT)},
        "summary": summary,
        "latest": latest,
        "series": series,
        "daily": daily,
        "by_context": by_context,
        "heatmap": {"rows": WEEKDAYS, "cols": SLOTS, "cells": heat},
    }


@app.get("/api/analytics")
def api_analytics():
    return jsonify(build_analytics(int_arg("days", 7, 1, 365)))


@app.get("/api/report-data")
def api_report_data():
    """Données exactement celles qui seront envoyées au Cloud après consentement.

    Les notes libres ne sont volontairement jamais incluses. Les chiffres sont calculés ici,
    de façon déterministe ; l'IA ne fait que les reformuler.
    """
    days = int_arg("days", 7, 1, 90)
    now = datetime.now()
    since = (now - timedelta(days=days)).strftime(FMT)
    rows = list(reversed(database.list_measures(since=since)))  # ordre chronologique
    measures = [
        {
            "value": r["value"],
            "context": CONTEXTS.get(r["context"], r["context"]),
            "measured_at": r["measured_at"],
            "alert": alert_level(r["value"]),
        }
        for r in rows
    ]

    stats = {"count": len(measures), "insufficient": len(measures) < 3}
    if measures:
        values = [m["value"] for m in measures]
        lo = min(measures, key=lambda m: m["value"])
        hi = max(measures, key=lambda m: m["value"])
        stats.update(
            {
                "mean": round(sum(values) / len(values), 2),
                "min": {"value": lo["value"], "measured_at": lo["measured_at"], "context": lo["context"]},
                "max": {"value": hi["value"], "measured_at": hi["measured_at"], "context": hi["context"]},
                "low_alerts": sum(1 for m in measures if m["alert"] == "low"),
                "high_alerts": sum(1 for m in measures if m["alert"] == "high"),
            }
        )
    return jsonify(
        {
            "period": {"days": days, "from": since, "to": now.strftime(FMT)},
            "stats": stats,
            "measures": measures,
        }
    )


# --- Export CSV (ouvre directement dans Excel en français) ---------------------------------
def _csv_safe(text):
    return "'" + text if text[:1] in ("=", "+", "-", "@") else text


@app.get("/export.csv")
def export_csv():
    context = request.args.get("context")
    rows = database.list_measures(
        since=since_for(int_arg("days")), context=context if context in CONTEXTS else None
    )
    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=";")
    writer.writerow(["date_heure", "glycemie_g_L", "contexte", "note"])
    for r in reversed(rows):
        writer.writerow(
            [
                r["measured_at"].replace("T", " "),
                f"{r['value']:.2f}".replace(".", ","),
                CONTEXTS.get(r["context"], r["context"]),
                _csv_safe(r["note"]),
            ]
        )
    return Response(
        "\ufeff" + buf.getvalue(),  # BOM : accents corrects dans Excel
        mimetype="text/csv",
        headers={"Content-Disposition": "attachment; filename=gluconote.csv"},
    )


# --- Données de démonstration (fictives, supprimables) --------------------------------------
def make_demo_rows(days=30):
    rnd = random.Random(2026)  # reproductible
    now = datetime.now()
    plan = [  # contexte, heure, minute, moyenne, écart
        ("a_jeun", 7, 30, 1.00, 0.12),
        ("avant_repas", 12, 0, 1.05, 0.14),
        ("apres_repas", 14, 15, 1.55, 0.25),
        ("avant_repas", 18, 30, 1.05, 0.14),
        ("coucher", 22, 30, 1.20, 0.18),
    ]
    rows = []
    for back in range(days - 1, -1, -1):
        day = now.date() - timedelta(days=back)
        if back > 0 and rnd.random() < 0.06:
            continue  # quelques jours sans mesure
        for ctx, h, m, mu, sd in plan:
            dt = datetime.combine(day, datetime.min.time()).replace(hour=h, minute=m)
            if dt > now:
                continue
            value = rnd.gauss(mu, sd)
            roll = rnd.random()
            if roll < 0.025 and ctx in ("a_jeun", "avant_repas"):
                value = rnd.uniform(0.55, 0.68)
            elif roll > 0.975 and ctx == "apres_repas":
                value = rnd.uniform(3.05, 3.4)
            value = round(min(max(value, 0.3), 5.0), 2)
            rows.append((value, ctx, dt.strftime(FMT), ""))
    return rows


@app.post("/api/demo")
def api_demo_seed():
    database.delete_demo()  # on régénère proprement
    added = database.add_many(make_demo_rows(30), demo=1)
    return jsonify({"added": added, **database.counts()}), 201


@app.delete("/api/demo")
def api_demo_delete():
    removed = database.delete_demo()
    return jsonify({"removed": removed, **database.counts()})


@app.get("/api/info")
def api_info():
    return jsonify({**database.counts(), "file": "gluconote.db"})


database.init_db()

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
