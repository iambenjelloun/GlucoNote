import { $, $$, el, api, fmtValue, fmtDate, nowLocalInput, thresholds, toast } from "./common.js";

const { low, high, vmin, vmax } = thresholds();
const valueInput = $("#value");
const MAXG = 4;

// Accepts both "1.10" and "1,10"
const parse = (txt) => parseFloat(String(txt).trim().replace(",", "."));

function updateZone() {
  const v = parse(valueInput.value);
  const marker = $("#marker"), zone = $("#zone-text");
  if (!Number.isFinite(v)) { marker.hidden = true; zone.textContent = "Enter a value"; return; }
  marker.hidden = false;
  marker.style.left = Math.min(Math.max(v / MAXG, 0), 1) * 100 + "%";
  zone.textContent = v < vmin || v > vmax ? "Outside input range (0.2 – 6.0)" : v < low ? "Below the low threshold" : v > high ? "Above the high threshold" : "Between the thresholds";
}

valueInput.addEventListener("input", updateZone);
$$(".step").forEach((b) => b.addEventListener("click", () => {
  const cur = parse(valueInput.value);
  const next = (Number.isFinite(cur) ? cur : 1.0) + Number(b.dataset.step);
  valueInput.value = fmtValue(Math.min(Math.max(next, vmin), vmax));
  updateZone();
}));

function showError(msg) { const p = $("#form-error"); p.textContent = msg || ""; p.hidden = !msg; }

function renderResult(data) {
  const box = $("#result");
  box.replaceChildren();
  const m = data.measure;
  box.append(el("p", "stat-label", "Reading saved"));
  const big = el("p", "result-big", fmtValue(m.value));
  big.append(el("small", "sub", " g/L"));
  box.append(big);
  const meta = el("p", "meta");
  meta.style.marginTop = "8px";
  meta.append(el("span", "chip", m.context_label), document.createTextNode(fmtDate(m.measured_at)));
  box.append(meta);
  const a = data.alert;
  const note = el("div", `alert ${a ? a.level : "ok"}`);
  note.setAttribute("role", "alert");
  if (a) note.append(el("strong", "", a.title), document.createTextNode(a.message));
  else note.append(el("strong", "", "No alert"), document.createTextNode("This value is between the app's alert thresholds (0.70 and 3.00 g/L)."));
  box.append(note);
  const actions = el("div", "hero-actions");
  const a1 = el("a", "btn primary", "View dashboard"); a1.href = "/";
  const a2 = el("a", "btn ghost", "View charts"); a2.href = "/courbes";
  actions.append(a1, a2);
  box.append(actions);
}

$("#measure-form").addEventListener("submit", async (e) => {
  e.preventDefault();
  showError("");
  const payload = {
    value: valueInput.value,
    context: ($("input[name=context]:checked") || {}).value,
    measured_at: $("#measured_at").value,
    note: $("#note").value,
  };
  try {
    const data = await api("/api/measures", { method: "POST", body: JSON.stringify(payload) });
    renderResult(data);
    toast(`Reading of ${fmtValue(data.measure.value)} g/L saved`);
    valueInput.value = ""; $("#note").value = ""; $("#measured_at").value = nowLocalInput();
    updateZone();
    valueInput.focus();
  } catch (err) {
    showError(err.message);
  }
});

$("#measured_at").value = nowLocalInput();
updateZone();