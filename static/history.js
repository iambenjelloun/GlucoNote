import { $, $$, el, api, fmtValue, fmtTime, fmtDayLong, toast, plural, ALERT_LABEL } from "./common.js";

let days = "30";

function exportHref() {
  const p = new URLSearchParams();
  if (days !== "all") p.set("days", days);
  if ($("#h-context").value) p.set("context", $("#h-context").value);
  return "/export.csv" + (p.toString() ? "?" + p : "");
}

const trashIcon = '<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M4.5 7h15"/><path d="M9.5 7V4.5h5V7"/><path d="m6.5 7 1 12.5h9l1-12.5"/></svg>';

async function load() {
  const p = new URLSearchParams();
  if (days !== "all") p.set("days", days);
  if ($("#h-context").value) p.set("context", $("#h-context").value);
  $("#export-link").href = exportHref();
  const data = await api("/api/measures?" + p);
  render(data.measures);
}

function render(measures) {
  const box = $("#h-list");
  box.replaceChildren();
  $("#h-count").textContent = measures.length ? `${plural(measures.length, "reading")} shown` : "No readings for this filter";
  if (!measures.length) {
    const e = el("div", "card empty");
    e.append(el("h2", "", "Nothing to display"), el("p", "sub", "Try another period, or add a reading."));
    const a = el("a", "btn primary", "Add a reading"); a.href = "/ajouter"; e.append(a);
    box.append(e);
    return;
  }
  const groups = new Map();
  for (const m of measures) {
    const d = m.measured_at.slice(0, 10);
    if (!groups.has(d)) groups.set(d, []);
    groups.get(d).push(m);
  }
  for (const [date, items] of groups) {
    const g = el("section", "day-group");
    const mean = items.reduce((a, m) => a + m.value, 0) / items.length;
    const head = el("div", "day-head");
    head.append(el("h2", "", fmtDayLong(date)), el("span", "", `${plural(items.length, "reading")} · avg. ${fmtValue(mean)} g/L`));
    const card = el("div", "card");
    card.style.padding = "6px 20px";
    const ul = el("ul", "rows");
    for (const m of items) {
      const li = el("li");
      const v = el("span", `val ${m.alert || ""}`, fmtValue(m.value)); v.append(el("small", "", " g/L"));
      const meta = el("span", "meta");
      meta.append(el("span", "", fmtTime(m.measured_at)), el("span", "chip", m.context_label));
      if (m.alert) meta.append(el("span", `chip ${m.alert}`, ALERT_LABEL[m.alert]));
      if (m.demo) meta.append(el("span", "chip demo", "demo"));
      const del = el("button", "icon-btn");
      del.type = "button"; del.innerHTML = trashIcon;
      del.setAttribute("aria-label", `Delete the ${fmtValue(m.value)} g/L reading from ${fmtTime(m.measured_at)}`);
      del.addEventListener("click", async () => {
        if (!window.confirm(`Delete the ${fmtValue(m.value)} g/L reading?`)) return;
        try { await api(`/api/measures/${m.id}`, { method: "DELETE" }); toast("Reading deleted"); load(); }
        catch (err) { toast(err.message); }
      });
      li.append(v, meta, del);
      if (m.note) li.append(el("span", "note", m.note));
      ul.append(li);
    }
    card.append(ul); g.append(head, card); box.append(g);
  }
}

$$("#h-period button").forEach((b) => b.addEventListener("click", () => {
  $$("#h-period button").forEach((x) => x.classList.toggle("on", x === b));
  days = b.dataset.days; load();
}));
$("#h-context").addEventListener("change", load);
load().catch((e) => { $("#h-count").textContent = e.message; });