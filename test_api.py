"""Tests rapides de l'API (sans navigateur) : python test_api.py"""
import os
import tempfile

os.environ["GLUCONOTE_DB"] = os.path.join(tempfile.mkdtemp(), "test.db")

import app as gluconote  # noqa: E402

client = gluconote.app.test_client()
now = "2026-11-29T08:00"


def post(value, ctx="a_jeun", note=""):
    return client.post("/api/measures", json={"value": value, "context": ctx, "measured_at": now, "note": note})


def check(label, cond):
    print(("OK   " if cond else "FAIL ") + label)
    assert cond, label


r = post("1,10"); check("1,10 accepté, sans alerte", r.status_code == 201 and r.json["alert"] is None)
r = post("0,55"); check("0,55 -> alerte basse", r.status_code == 201 and r.json["alert"]["level"] == "low")
r = post("3,40"); check("3,40 -> alerte haute", r.status_code == 201 and r.json["alert"]["level"] == "high")
r = post("0,70"); check("0,70 pile -> pas d'alerte", r.json["alert"] is None)
r = post("3,00"); check("3,00 pile -> pas d'alerte", r.json["alert"] is None)
r = post("0,10"); check("0,10 refusé", r.status_code == 400 and "0,2" in r.json["error"])
r = post("9,00"); check("9,00 refusé", r.status_code == 400)
r = post("abc"); check("texte refusé", r.status_code == 400)
r = post("1,2", ctx="nimporte"); check("contexte invalide refusé", r.status_code == 400)
r = post("1,2", note="x" * 301); check("note trop longue refusée", r.status_code == 400)

lst = client.get("/api/measures").json
check("5 mesures enregistrées", lst["count"] == 5)
first = lst["measures"][0]["id"]
check("suppression OK", client.delete(f"/api/measures/{first}").status_code == 200)
check("suppression persistée", client.get("/api/measures").json["count"] == 4)
check("suppression inconnue -> 404", client.delete("/api/measures/9999").status_code == 404)
check("filtre contexte invalide -> 400", client.get("/api/measures?context=zzz").status_code == 400)

rep = client.get("/api/report-data?days=90").json
check("rapport : pas de notes envoyées", all("note" not in m for m in rep["measures"]))

# Démonstration : génération, analyses, suppression sans toucher aux vraies mesures
r = client.post("/api/demo"); check("démo générée", r.status_code == 201 and r.json["added"] > 100)
info = client.get("/api/info").json
check("démo comptée à part", info["demo"] == r.json["added"] and info["total"] == info["demo"] + 4)
a = client.get("/api/analytics?days=30").json
s = a["summary"]
check("analyse : cohérence des comptes", s["count"] == s["low"] + s["between"] + s["high"] and s["count"] > 100)
check("analyse : moyenne plausible", 0.8 < s["mean"] < 1.6 and s["min"] <= s["mean"] <= s["max"])
check("analyse : série de jours >= 1", s["streak_days"] >= 1)
check("analyse : carte horaire 7x4", len(a["heatmap"]["cells"]) == 7 and all(len(r_) == 4 for r_ in a["heatmap"]["cells"]))
check("analyse : dernière mesure fournie", a["latest"] is not None and "minutes_ago" in a["latest"])
r = client.delete("/api/demo"); check("démo supprimée", r.status_code == 200 and r.json["demo"] == 0)
check("vraies mesures conservées", client.get("/api/info").json["total"] == 4)

csv = client.get("/export.csv")
check("export CSV", csv.status_code == 200 and "attachment" in csv.headers["Content-Disposition"] and b"glycemie_g_L" in csv.data)
for path in ["/", "/ajouter", "/historique", "/courbes", "/assistant", "/parametres"]:
    check(f"page {path} servie", client.get(path).status_code == 200)
for js in ["common", "charts", "dashboard", "add", "history", "curves", "assistant", "settings", "ai"]:
    check(f"{js}.js servi en JavaScript", "javascript" in client.get(f"/static/{js}.js").content_type)
print("Tous les tests passent.")
