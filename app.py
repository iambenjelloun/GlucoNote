"""GlucoNote Web – serveur Flask local (pages + API SQLite).

Flask ne fait PAS d'appel IA : Firebase AI Logic est appelé depuis le navigateur (static/ai.js).
"""
import math
import mimetypes
from datetime import datetime, timedelta

from flask import Flask, jsonify, render_template, request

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

CONTEXTS = {
    "a_jeun": "À jeun",
    "avant_repas": "Avant repas",
    "apres_repas": "Après repas",
    "coucher": "Coucher",
    "autre": "Autre",
}
NOTE_MAX = 300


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
    return dt.strftime("%Y-%m-%dT%H:%M")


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
    }


# --- Pages ----------------------------------------------------------------------------------
@app.get("/")
def index():
    return render_template("index.html")


# --- API ------------------------------------------------------------------------------------
@app.get("/api/measures")
def api_list():
    measures = [public_measure(r) for r in database.list_measures()]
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


@app.get("/api/report-data")
def api_report_data():
    """Données exactement celles qui seront envoyées au Cloud après consentement.

    Les notes libres ne sont volontairement jamais incluses. Les chiffres sont calculés ici,
    de façon déterministe ; l'IA ne fait que les reformuler.
    """
    try:
        days = int(request.args.get("days", 7))
    except ValueError:
        days = 7
    days = max(1, min(days, 90))

    now = datetime.now()
    since = (now - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M")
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
            "period": {"days": days, "from": since, "to": now.strftime("%Y-%m-%dT%H:%M")},
            "stats": stats,
            "measures": measures,
        }
    )


database.init_db()

if __name__ == "__main__":
    app.run(host="127.0.0.1", port=5000, debug=False)
