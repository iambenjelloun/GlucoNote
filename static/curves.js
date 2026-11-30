import { $, $$, el, api, fmtNum, countUp, thresholds, plural } from "./common.js";
import { lineChart, rangeChart, donut, contextBars, heatmap } from "./charts.js";

const { low, high } = thresholds();

async function load(days) {
  const data = await api(`/api/analytics?days=${days}`);
  const s = data.summary;
  $("#c-empty").hidden = s.count > 0;
  $("#c-body").hidden = s.count === 0;
  if (!s.count) return;

  countUp($("#k-mean"), s.mean, 2); countUp($("#k-min"), s.min, 2); countUp($("#k-max"), s.max, 2);
  if (s.sd === null) $("#k-sd").textContent = "–"; else countUp($("#k-sd"), s.sd, 2);
  $("#k-count").textContent = `${plural(s.count, "reading")} over ${days} days`;

  const { dense } = lineChart($("#line-chart"), data, { low, high });
  $("#line-note").textContent = dense ? "Thick line: daily average · small dots: each reading (colored dots are outside the thresholds)." : "Each dot is a reading; hover over or tap the curve for details.";
  if (data.daily.length) rangeChart($("#range-chart"), data, { low, high });

  donut($("#donut"), [
    { value: s.low, color: "var(--low)" },
    { value: s.between, color: "var(--ok)" },
    { value: s.high, color: "var(--high)" },
  ], s.count);
  const legend = $("#donut-legend");
  legend.replaceChildren();
  [["var(--low)", `Below ${fmtNum(low)} g/L`, s.low], ["var(--ok)", "Between the thresholds", s.between], ["var(--high)", `Above ${fmtNum(high)} g/L`, s.high]].forEach(([c, label, n]) => {
    const li = el("li"); const i = el("i"); i.style.background = c;
    li.append(i, el("span", "", label), el("b", "", `${n} · ${Math.round((100 * n) / s.count)} %`));
    legend.append(li);
  });

  contextBars($("#ctx-bars"), data.by_context);
  heatmap($("#heatmap"), data.heatmap);
}

$$("#c-period button").forEach((b) => b.addEventListener("click", () => {
  $$("#c-period button").forEach((x) => x.classList.toggle("on", x === b));
  load(b.dataset.days).catch((e) => alert(e.message));
}));
load(7).catch((e) => { $("#c-empty").hidden = false; $("#c-empty h2").textContent = e.message; });