import { $, el, api, fmtValue, fmtDate, countUp, thresholds, ago, plural, ALERT_LABEL, LOCALE } from "./common.js";
import { gauge, lineChart } from "./charts.js";

const { low, high } = thresholds();

function greeting() {
  const h = new Date().getHours();
  return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening";
}

function renderRecent(measures) {
  const list = $("#recent");
  list.replaceChildren();
  if (!measures.length) { list.append(el("li", "sub", "No readings yet.")); return; }
  for (const m of measures) {
    const li = el("li");
    const v = el("span", `val ${m.alert || ""}`, fmtValue(m.value));
    v.append(el("small", "", " g/L"));
    const meta = el("span", "meta");
    meta.append(el("span", "chip", m.context_label));
    if (m.alert) meta.append(el("span", `chip ${m.alert}`, ALERT_LABEL[m.alert]));
    li.append(v, meta, el("span", "meta", fmtDate(m.measured_at)));
    list.append(li);
  }
}

async function init() {
  $("#today-date").textContent = new Date().toLocaleDateString(LOCALE, { weekday: "long", day: "numeric", month: "long" });
  $("#greet").textContent = greeting();
  const [week, recent] = await Promise.all([api("/api/analytics?days=7"), api("/api/measures?limit=5")]);
  const { summary: s, latest } = week;

  gauge($("#gauge"), latest ? latest.value : null, { low, high });
  if (latest) {
    $("#gauge-cap").textContent = `${latest.context_label} · ${ago(latest.minutes_ago)}`;
    $("#hero-sub").textContent = `Last reading: ${ago(latest.minutes_ago)}. ${plural(s.count, "reading")} this week.`;
    if (latest.alert_info && latest.minutes_ago < 1440) {
      const a = el("div", `alert ${latest.alert_info.level}`);
      a.setAttribute("role", "alert");
      a.append(el("strong", "", latest.alert_info.title), document.createTextNode(latest.alert_info.message));
      $("#alert-slot").append(a);
    }
  } else {
    $("#hero-sub").textContent = "Welcome! Add your first reading, or load demo data in the settings.";
    $("#gauge-cap").textContent = "No readings yet";
  }

  countUp($("#s-mean"), s.mean, 2);
  countUp($("#s-min"), s.min, 2);
  countUp($("#s-max"), s.max, 2);
  countUp($("#s-clean"), s.no_alert_pct, 0);
  countUp($("#s-streak"), s.streak_days, 0);
  $("#s-mean-sub").textContent = s.count ? `over ${plural(s.count, "reading")}` : "no data yet";
  $("#s-clean-sub").textContent = s.count ? `${s.low} low · ${s.high} high` : "of readings over 7 days";

  if (s.count) lineChart($("#week-chart"), week, { low, high });
  else $("#week-chart").append(el("p", "sub", "This week's readings will appear here as a curve."));
  renderRecent(recent.measures);
}

init().catch((e) => { $("#hero-sub").textContent = e.message; });