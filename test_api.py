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

rep = client.get("/api/report-data?days=90").json
check("rapport : pas de notes envoyées", all("note" not in m for m in rep["measures"]))
check("page d'accueil servie", client.get("/").status_code == 200)
check("app.js servi en JavaScript", "javascript" in client.get("/static/app.js").content_type)
print("Tous les tests passent.")
