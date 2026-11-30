// Utilities shared by all GlucoNote pages.
export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

// Locale used for dates. Change to "en-US" for US formats (e.g. "Monday, November 30").
export const LOCALE = "en-GB";

export function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text; // never innerHTML for user-entered text
  return node;
}

export async function api(path, options = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...options });
  let data = null;
  try { data = await res.json(); } catch { /* empty response */ }
  if (!res.ok) throw new Error((data && data.error) || `Server error (${res.status})`);
  return data;
}

export const CONTEXT_LABEL = { a_jeun: "Fasting", avant_repas: "Before meal", apres_repas: "After meal", coucher: "Bedtime", autre: "Other" };
export const ALERT_LABEL = { low: "Low alert", high: "High alert" };

export const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;

export const fmtNum = (v, d = 2) => Number(v).toFixed(d);
export const fmtValue = (v) => fmtNum(v, 2);
export const fmtDate = (s) => new Date(s).toLocaleString(LOCALE, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
export const fmtTime = (s) => s.slice(11, 16);
export const fmtDayLong = (d) => new Date(d + "T12:00").toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" });

export function nowLocalInput() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}
export const todayPrefix = () => nowLocalInput().slice(0, 10);

export function thresholds() {
  const d = document.body.dataset;
  return { low: Number(d.low), high: Number(d.high), vmin: Number(d.vmin), vmax: Number(d.vmax) };
}

export function ago(minutes) {
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  if (minutes < 1440) return `${Math.round(minutes / 60)} h ago`;
  const d = Math.round(minutes / 1440);
  return `${d} day${d > 1 ? "s" : ""} ago`;
}

let toastTimer;
export function toast(message) {
  const t = $("#toast");
  if (!t) return;
  t.textContent = message;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 3200);
}

const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
export function countUp(node, to, decimals = 2, duration = 750) {
  if (to === null || to === undefined) { node.textContent = "–"; return; }
  const fmt = (v) => Number(v).toFixed(decimals);
  if (reduced) { node.textContent = fmt(to); return; }
  const t0 = performance.now();
  const tick = (now) => {
    const p = Math.min(1, (now - t0) / duration);
    node.textContent = fmt(to * (1 - Math.pow(1 - p, 3)));
    if (p < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

// ---- Light / dark theme ----
function applyThemeLabels() {
  const dark = document.documentElement.dataset.theme === "dark";
  $$(".js-theme span").forEach((s) => { s.textContent = dark ? "Light mode" : "Dark mode"; });
}
$$(".js-theme").forEach((btn) =>
  btn.addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("gn-theme", next); } catch { /* storage unavailable */ }
    applyThemeLabels();
  })
);
applyThemeLabels();