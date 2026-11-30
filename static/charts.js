// Graphiques SVG faits maison : aucune dépendance, fonctionnent hors ligne, suivent le thème via les variables CSS.
const NS = "http://www.w3.org/2000/svg";
const reduced = matchMedia("(prefers-reduced-motion: reduce)").matches;
const comma = (v, d = 2) => Number(v).toFixed(d).replace(".", ",");

function s(tag, attrs = {}, parent) {
  const n = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.append(n);
  return n;
}
function text(parent, x, y, str, cls, anchor) {
  const t = s("text", { x, y, class: cls }, parent);
  if (anchor) t.setAttribute("text-anchor", anchor);
  t.textContent = str;
  return t;
}

function makeTip(container) {
  container.querySelector(".chart-tip")?.remove();
  const tip = document.createElement("div");
  tip.className = "chart-tip";
  tip.hidden = true;
  container.append(tip);
  return {
    show(cx, cy, html) {
      tip.innerHTML = html; // contenu maîtrisé : nombres, dates et libellés fixes
      tip.hidden = false;
      const r = container.getBoundingClientRect();
      const w = tip.offsetWidth;
      tip.style.left = Math.min(Math.max(cx - r.left - w / 2, 4), Math.max(4, r.width - w - 4)) + "px";
      tip.style.top = Math.max(0, cy - r.top - tip.offsetHeight - 14) + "px";
    },
    hide() { tip.hidden = true; },
  };
}

// Courbe lissée qui ne dépasse jamais les points (interpolation monotone de Fritsch–Carlson).
function smoothPath(pts) {
  const n = pts.length;
  if (n === 1) return `M${pts[0].x},${pts[0].y}`;
  const dx = [], m = [];
  for (let i = 0; i < n - 1; i++) { dx[i] = pts[i + 1].x - pts[i].x; m[i] = (pts[i + 1].y - pts[i].y) / dx[i]; }
  const t = new Array(n);
  t[0] = m[0]; t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) t[i] = m[i - 1] * m[i] <= 0 ? 0 : (m[i - 1] + m[i]) / 2;
  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) { t[i] = 0; t[i + 1] = 0; continue; }
    const a = t[i] / m[i], b = t[i + 1] / m[i], q = a * a + b * b;
    if (q > 9) { const k = 3 / Math.sqrt(q); t[i] = k * a * m[i]; t[i + 1] = k * b * m[i]; }
  }
  let d = `M${pts[0].x},${pts[0].y}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    d += ` C${pts[i].x + h},${pts[i].y + t[i] * h} ${pts[i + 1].x - h},${pts[i + 1].y - t[i + 1] * h} ${pts[i + 1].x},${pts[i + 1].y}`;
  }
  return d;
}

// Repère commun : grille, graduations, zones et lignes de seuil.
function frame(container, { W, H, maxV, low, high }) {
  container.querySelectorAll("svg").forEach((n) => n.remove());
  const m = { l: 44, r: 14, t: 14, b: 32 };
  const yMax = Math.ceil(Math.max(2, maxV + 0.2) * 2) / 2;
  const y = (v) => m.t + (1 - v / yMax) * (H - m.t - m.b);
  const svg = s("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Graphique de glycémie" });
  container.prepend(svg);
  s("rect", { x: m.l, y: y(low), width: W - m.l - m.r, height: y(0) - y(low), fill: "var(--low)", opacity: ".07" }, svg);
  if (yMax > high) s("rect", { x: m.l, y: y(yMax), width: W - m.l - m.r, height: y(high) - y(yMax), fill: "var(--high)", opacity: ".09" }, svg);
  const step = yMax > 3 ? 1 : 0.5;
  for (let v = 0; v <= yMax + 1e-9; v += step) {
    s("line", { x1: m.l, x2: W - m.r, y1: y(v), y2: y(v), class: "grid-line" }, svg);
    text(svg, m.l - 8, y(v) + 4, comma(v, 1), "ax", "end");
  }
  s("line", { x1: m.l, x2: W - m.r, y1: y(low), y2: y(low), class: "thr low" }, svg);
  text(svg, W - m.r - 4, y(low) - 6, `seuil bas ${comma(low)}`, "ax thr-label", "end").style.fill = "var(--low)";
  if (yMax >= high) {
    s("line", { x1: m.l, x2: W - m.r, y1: y(high), y2: y(high), class: "thr high" }, svg);
    text(svg, W - m.r - 4, y(high) + 14, `seuil haut ${comma(high)}`, "ax thr-label", "end").style.fill = "var(--high)";
  }
  return { svg, y, m, yMax };
}

const colorFor = (alert) => (alert === "low" ? "var(--low)" : alert === "high" ? "var(--high)" : "var(--brand)");
const dayLabel = (t) => new Date(t).toLocaleDateString("fr-FR", { day: "2-digit", month: "2-digit" });
const stamp = (t) => new Date(t).toLocaleString("fr-FR", { weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });

const sizeOf = (container, ratio, minH, maxH) => {
  const W = Math.max(300, Math.round(container.clientWidth || 860));
  return { W, H: Math.min(maxH, Math.max(minH, Math.round(W * ratio))) };
};

// Redessine le graphique si la largeur du conteneur change vraiment (rotation, fenêtre redimensionnée).
function watch(container, redraw) {
  container._ro?.disconnect();
  let w = container.clientWidth;
  const ro = new ResizeObserver(() => {
    if (Math.abs(container.clientWidth - w) > 40) { w = container.clientWidth; redraw(); }
  });
  ro.observe(container);
  container._ro = ro;
}

/** Courbe principale : mesures lissées, zones d'alerte, infobulle. Au-delà de 40 mesures, la moyenne du jour passe au premier plan. */
export function lineChart(container, data, opts) {
  const { low, high } = opts;
  const { W, H } = sizeOf(container, 0.4, 230, 360);
  const series = data.series;
  const dense = series.length > 40;
  const maxV = Math.max(...series.map((p) => p.value));
  const { svg, y, m } = frame(container, { W, H, maxV, low, high });
  const t0 = new Date(data.period.from).getTime(), t1 = new Date(data.period.to).getTime();
  const span = Math.max(t1 - t0, 1);
  const x = (t) => m.l + ((new Date(t).getTime() - t0) / span) * (W - m.l - m.r);

  const ticks = W < 520 ? 4 : 6;
  for (let i = 0; i <= ticks; i++) {
    const t = t0 + (span * i) / ticks;
    text(svg, m.l + ((W - m.l - m.r) * i) / ticks, H - 8, dayLabel(t), "ax", i === 0 ? "start" : i === ticks ? "end" : "middle");
  }

  let lastX = -1;
  const pts = series.map((p) => { lastX = Math.max(x(p.t), lastX + 0.6); return { x: lastX, y: y(p.value), p }; });
  const main = dense ? data.daily.map((d) => ({ x: x(d.date + "T12:00"), y: y(d.mean) })) : pts;

  const gid = "ag" + Math.random().toString(36).slice(2, 7);
  const defs = s("defs", {}, svg);
  const grad = s("linearGradient", { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }, defs);
  s("stop", { offset: "0", "stop-color": "var(--brand)", "stop-opacity": ".30" }, grad);
  s("stop", { offset: "1", "stop-color": "var(--brand)", "stop-opacity": "0" }, grad);

  if (dense) s("path", { d: smoothPath(pts), fill: "none", stroke: "var(--brand)", "stroke-width": 1.2, opacity: ".28", "stroke-linejoin": "round" }, svg);
  const d = smoothPath(main);
  if (main.length > 1) s("path", { d: `${d} L${main.at(-1).x},${y(0)} L${main[0].x},${y(0)} Z`, fill: `url(#${gid})` }, svg);
  const line = s("path", { d, fill: "none", stroke: "var(--brand)", "stroke-width": dense ? 3.5 : 3, "stroke-linecap": "round", "stroke-linejoin": "round" }, svg);
  if (!reduced && main.length > 1) {
    const len = line.getTotalLength();
    line.style.strokeDasharray = len; line.style.strokeDashoffset = len;
    line.getBoundingClientRect();
    line.style.transition = "stroke-dashoffset 1.2s cubic-bezier(.3,.7,.2,1)";
    requestAnimationFrame(() => { line.style.strokeDashoffset = 0; });
  }

  const guide = s("line", { y1: m.t, y2: y(0), stroke: "var(--muted)", "stroke-dasharray": "3 4", opacity: 0 }, svg);
  const baseR = pts.map((q) => (dense && !q.p.alert ? 2.2 : 4.5));
  const dots = pts.map((q, i) => s("circle", { cx: q.x, cy: q.y, r: baseR[i], fill: colorFor(q.p.alert), stroke: "var(--solid)", "stroke-width": dense && !q.p.alert ? 0.8 : 2, opacity: dense && !q.p.alert ? ".55" : "1" }, svg));

  const tip = makeTip(container);
  let active = -1;
  const move = (e) => {
    const box = svg.getBoundingClientRect();
    const px = ((e.clientX - box.left) / box.width) * W;
    let best = 0;
    pts.forEach((q, i) => { if (Math.abs(q.x - px) < Math.abs(pts[best].x - px)) best = i; });
    if (active >= 0) dots[active].setAttribute("r", baseR[active]);
    active = best;
    dots[best].setAttribute("r", 6.5);
    guide.setAttribute("x1", pts[best].x); guide.setAttribute("x2", pts[best].x); guide.setAttribute("opacity", 0.7);
    const p = pts[best].p;
    const cr = dots[best].getBoundingClientRect();
    tip.show(cr.left + cr.width / 2, cr.top, `<b>${comma(p.value)} g/L</b><br>${p.context_label}<br>${stamp(p.t)}`);
  };
  svg.addEventListener("pointermove", move);
  svg.addEventListener("pointerdown", move);
  svg.addEventListener("pointerleave", () => {
    tip.hide(); guide.setAttribute("opacity", 0);
    if (active >= 0) dots[active].setAttribute("r", baseR[active]);
    active = -1;
  });
  watch(container, () => lineChart(container, data, opts));
  return { dense };
}

/** Amplitude quotidienne : barre min–max et point de moyenne pour chaque jour. */
export function rangeChart(container, data, opts) {
  const { low, high } = opts;
  const { W, H } = sizeOf(container, 0.34, 220, 320);
  const maxV = Math.max(...data.daily.map((d) => d.max));
  const { svg, y, m } = frame(container, { W, H, maxV, low, high });
  const start = new Date(data.period.from.slice(0, 10) + "T12:00");
  const days = data.period.days;
  const slot = (W - m.l - m.r) / days;
  const bw = Math.min(16, Math.max(3, slot * 0.58));
  const byDate = Object.fromEntries(data.daily.map((d) => [d.date, d]));
  const tip = makeTip(container);
  const every = Math.ceil(days / (W < 520 ? 5 : 8));

  for (let i = 0; i < days; i++) {
    const dt = new Date(start); dt.setDate(start.getDate() + i);
    const key = dt.toISOString().slice(0, 10);
    const cx = m.l + slot * (i + 0.5);
    if (i % every === 0) text(svg, cx, H - 8, dayLabel(dt), "ax", "middle");
    const d = byDate[key];
    if (!d) continue;
    const top = y(d.max), bottom = y(d.min);
    const bar = s("rect", { x: cx - bw / 2, y: top, width: bw, height: Math.max(bottom - top, 7), rx: bw / 2, fill: "var(--brand)", opacity: ".28" }, svg);
    const dot = s("circle", { cx, cy: y(d.mean), r: Math.min(5, bw / 2 + 1), fill: "var(--brand)", stroke: "var(--solid)", "stroke-width": 1.5 }, svg);
    const hit = s("rect", { x: cx - slot / 2, y: m.t, width: slot, height: H - m.t - m.b, fill: "transparent" }, svg);
    const show = () => {
      bar.setAttribute("opacity", ".55");
      const bb = dot.getBoundingClientRect();
      tip.show(bb.left + bb.width / 2, bb.top, `<b>${dayLabel(dt)}</b> · ${d.count} mesure${d.count > 1 ? "s" : ""}<br>moy. ${comma(d.mean)} · min ${comma(d.min)} · max ${comma(d.max)}`);
    };
    hit.addEventListener("pointerenter", show);
    hit.addEventListener("pointerdown", show);
    hit.addEventListener("pointerleave", () => { bar.setAttribute("opacity", ".28"); tip.hide(); });
  }
  watch(container, () => rangeChart(container, data, opts));
}

/** Anneau : répartition par rapport aux seuils d'alerte. */
export function donut(container, parts, total) {
  container.replaceChildren();
  const size = 180, r = 66, sw = 24, C = 2 * Math.PI * r;
  const svg = s("svg", { viewBox: `0 0 ${size} ${size}`, role: "img", "aria-label": "Répartition des mesures" }, container);
  s("circle", { cx: 90, cy: 90, r, fill: "none", stroke: "var(--line)", "stroke-width": sw }, svg);
  let acc = 0;
  parts.forEach((p) => {
    if (!p.value) return;
    const len = (p.value / total) * C;
    const c = s("circle", { cx: 90, cy: 90, r, fill: "none", stroke: p.color, "stroke-width": sw, "stroke-dasharray": `${Math.max(len - 2, 0.1)} ${C}`, "stroke-dashoffset": -acc, transform: "rotate(-90 90 90)" }, svg);
    if (!reduced) { c.style.opacity = 0; c.style.transition = "opacity .8s"; requestAnimationFrame(() => { c.style.opacity = 1; }); }
    acc += len;
  });
  text(svg, 90, 92, String(total), "d-big", "middle");
  text(svg, 90, 110, "mesures", "d-sm", "middle");
}

/** Barres horizontales : moyenne par contexte. */
export function contextBars(container, items) {
  container.replaceChildren();
  const max = Math.max(...items.map((i) => i.mean));
  items.forEach((it) => {
    const row = document.createElement("div"); row.className = "bar-row";
    const label = document.createElement("span"); label.textContent = it.label;
    const track = document.createElement("span"); track.className = "bar-track";
    const fill = document.createElement("i"); fill.className = "bar-fill"; track.append(fill);
    const val = document.createElement("b"); val.textContent = comma(it.mean);
    val.title = `${it.count} mesure${it.count > 1 ? "s" : ""}`;
    row.append(label, track, val);
    container.append(row);
    requestAnimationFrame(() => requestAnimationFrame(() => { fill.style.width = Math.max(5, (it.mean / max) * 100) + "%"; }));
  });
}

/** Carte horaire : moyenne par jour de la semaine et moment de la journée. */
export function heatmap(container, heat) {
  container.replaceChildren();
  const vals = heat.cells.flat().filter(Boolean).map((c) => c.mean);
  const lo = Math.min(...vals), hi = Math.max(...vals);
  const grid = document.createElement("div"); grid.className = "heat";
  grid.append(document.createElement("span"));
  heat.cols.forEach((c) => { const h = document.createElement("span"); h.className = "h-col"; h.textContent = c; grid.append(h); });
  heat.rows.forEach((rowName, ri) => {
    const rl = document.createElement("span"); rl.className = "h-row"; rl.textContent = rowName; grid.append(rl);
    heat.cells[ri].forEach((c) => {
      const cell = document.createElement("span");
      if (!c) { cell.className = "cell none"; cell.textContent = "–"; }
      else {
        const pct = 14 + 80 * ((c.mean - lo) / (hi - lo || 1));
        cell.className = "cell";
        cell.style.background = `color-mix(in srgb, var(--brand) ${pct}%, transparent)`;
        cell.style.color = pct > 62 ? "#fff" : "var(--ink)";
        cell.textContent = comma(c.mean);
        cell.title = `${c.count} mesure${c.count > 1 ? "s" : ""}`;
      }
      grid.append(cell);
    });
  });
  const scale = document.createElement("div"); scale.className = "heat-scale";
  scale.innerHTML = `<span>${comma(lo)}</span><i></i><span>${comma(hi)} g/L</span>`;
  container.append(grid, scale);
}

/** Jauge semi-circulaire : place la dernière mesure par rapport aux seuils d'alerte. */
export function gauge(container, value, { low, high, max = 4 }) {
  container.replaceChildren();
  const cx = 150, cy = 140, r = 118, sw = 22;
  const svg = s("svg", { viewBox: "0 0 300 232", role: "img", "aria-label": value == null ? "Aucune mesure" : `Dernière mesure ${comma(value)} g/L` }, container);
  const ang = (v) => 180 + (Math.min(Math.max(v, 0), max) / max) * 180;
  const pt = (a, rr = r) => [cx + rr * Math.cos((a * Math.PI) / 180), cy + rr * Math.sin((a * Math.PI) / 180)];
  const arc = (v0, v1, color) => {
    const [x0, y0] = pt(ang(v0) + 0.8), [x1, y1] = pt(ang(v1) - 0.8);
    s("path", { d: `M${x0},${y0} A${r},${r} 0 0 1 ${x1},${y1}`, fill: "none", stroke: color, "stroke-width": sw, "stroke-linecap": "butt", opacity: ".92" }, svg);
  };
  arc(0, low, "var(--low)"); arc(low, high, "var(--ok)"); arc(high, max, "var(--high)");
  text(svg, cx - r, cy + 24, "0", "g-end", "middle");
  text(svg, cx + r, cy + 24, `${max}+`, "g-end", "middle");
  const level = value == null ? "" : value < low ? "low" : value > high ? "high" : "";
  text(svg, cx, cy + 62, value == null ? "–" : comma(value), `g-val ${level}`, "middle");
  text(svg, cx, cy + 82, "g/L", "g-unit", "middle");
  if (value == null) return;
  const needle = s("g", { class: "needle" }, svg);
  needle.style.transformOrigin = `${cx}px ${cy}px`;
  s("path", { d: `M${cx - (r - sw / 2 - 8)},${cy} L${cx - 8},${cy - 5} L${cx - 8},${cy + 5} Z`, fill: "var(--ink)" }, needle);
  s("circle", { cx, cy, r: 9, fill: "var(--ink)" }, svg);
  s("circle", { cx, cy, r: 3.5, fill: "var(--solid)" }, svg);
  const deg = (ang(value) - 180).toFixed(1);
  if (reduced) needle.style.transform = `rotate(${deg}deg)`;
  else { needle.style.transform = "rotate(0deg)"; setTimeout(() => { needle.style.transform = `rotate(${deg}deg)`; }, 120); }
}
