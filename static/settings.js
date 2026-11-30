import { $, api, toast, plural } from "./common.js";

async function refresh() {
  const i = await api("/api/info");
  $("#info-line").textContent = `${plural(i.total, "reading")} saved` +
    (i.demo ? `, including ${i.demo} demo (fictional).` : ".");
}

$("#btn-seed").addEventListener("click", async () => {
  const btn = $("#btn-seed"); btn.disabled = true;
  try { const r = await api("/api/demo", { method: "POST" }); toast(`${r.added} demo readings created`); await refresh(); }
  catch (e) { toast(e.message); } finally { btn.disabled = false; }
});
$("#btn-unseed").addEventListener("click", async () => {
  if (!window.confirm("Delete only the demo readings? Your real readings will not be touched.")) return;
  try { const r = await api("/api/demo", { method: "DELETE" }); toast(`${r.removed} demo reading(s) deleted`); await refresh(); }
  catch (e) { toast(e.message); }
});
refresh().catch((e) => { $("#info-line").textContent = e.message; });