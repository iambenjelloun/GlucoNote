// Interface GlucoNote : mesures (API Flask/SQLite) + assistant IA (Firebase AI Logic via ai.js).

const $ = (sel) => document.querySelector(sel);
const state = { measures: [], cloudCalls: 0 };

// ---------- Utilitaires ----------
const fmtValue = (v) => Number(v).toFixed(2).replace(".", ",");

function nowLocalInput() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}
const todayPrefix = () => nowLocalInput().slice(0, 10);
const fmtDate = (s) => new Date(s).toLocaleString("fr-FR", { dateStyle: "medium", timeStyle: "short" });
const timeOnly = (s) => s.slice(11, 16);

function el(tag, className, text) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text; // jamais innerHTML : les notes sont saisies par l'utilisateur
  return node;
}

async function api(path, options = {}) {
  const res = await fetch(path, { headers: { "Content-Type": "application/json" }, ...options });
  let data = null;
  try { data = await res.json(); } catch { /* réponse vide */ }
  if (!res.ok) throw new Error((data && data.error) || `Erreur serveur (${res.status})`);
  return data;
}

const ALERT_LABEL = { low: "Alerte basse", high: "Alerte haute" };

// ---------- Affichage ----------
function renderLatest() {
  const box = $("#latest-body");
  box.replaceChildren();
  $("#count").textContent = state.measures.length;
  if (!state.measures.length) {
    box.append(el("p", "muted", "Aucune mesure pour l’instant. Ajoutez-en une ci-dessous."));
    return;
  }
  const m = state.measures[0];
  box.append(el("span", "latest-value", fmtValue(m.value)), el("span", "latest-unit", "g/L"));
  const meta = el("span", "h-meta");
  meta.append(el("span", "chip", m.context_label));
  if (m.alert) meta.append(el("span", `chip ${m.alert}`, ALERT_LABEL[m.alert]));
  meta.append(document.createTextNode(fmtDate(m.measured_at)));
  box.append(meta);
}

function renderHistory() {
  const list = $("#history");
  list.replaceChildren();
  $("#history-empty").classList.toggle("hidden", state.measures.length > 0);
  for (const m of state.measures) {
    const li = el("li");
    li.append(el("span", "h-value", `${fmtValue(m.value)} g/L`));

    const meta = el("span", "h-meta");
    meta.append(el("span", "chip", m.context_label));
    if (m.alert) meta.append(el("span", `chip ${m.alert}`, ALERT_LABEL[m.alert]));
    meta.append(document.createTextNode(fmtDate(m.measured_at)));
    li.append(meta);

    const del = el("button", "btn danger", "Supprimer");
    del.type = "button";
    del.setAttribute("aria-label", `Supprimer la mesure de ${fmtValue(m.value)} g/L du ${fmtDate(m.measured_at)}`);
    del.addEventListener("click", () => deleteMeasure(m));
    li.append(del);

    if (m.note) li.append(el("span", "h-note", m.note));
    list.append(li);
  }
}

async function loadMeasures() {
  const data = await api("/api/measures");
  state.measures = data.measures;
  renderLatest();
  renderHistory();
}

function showAlert(alert) {
  const box = $("#alert-box");
  box.replaceChildren();
  if (!alert) { box.classList.add("hidden"); return; }
  box.className = `alert ${alert.level}`;
  box.append(el("strong", "", alert.title), document.createTextNode(alert.message));
}

function setStatus(text) { $("#status").textContent = text; }
function showFormError(text) {
  const p = $("#form-error");
  p.textContent = text || "";
  p.classList.toggle("hidden", !text);
}

// ---------- Mesures ----------
async function onSubmit(event) {
  event.preventDefault();
  showFormError("");
  setStatus("");
  const payload = {
    value: $("#value").value,
    context: $("#context").value,
    measured_at: $("#measured_at").value,
    note: $("#note").value,
  };
  try {
    const data = await api("/api/measures", { method: "POST", body: JSON.stringify(payload) });
    showAlert(data.alert);           // règles fixes côté serveur, indépendantes de l'IA
    $("#value").value = "";
    $("#note").value = "";
    $("#measured_at").value = nowLocalInput();
    setStatus(`Mesure de ${fmtValue(data.measure.value)} g/L enregistrée.`);
    await loadMeasures();
  } catch (err) {
    showAlert(null);
    showFormError(err.message);
  }
}

async function deleteMeasure(m) {
  if (!window.confirm(`Supprimer la mesure de ${fmtValue(m.value)} g/L du ${fmtDate(m.measured_at)} ?`)) return;
  try {
    await api(`/api/measures/${m.id}`, { method: "DELETE" });
    setStatus("Mesure supprimée.");
    await loadMeasures();
  } catch (err) {
    showFormError(err.message);
  }
}

// ---------- Assistant IA ----------
let aiModule = null;
async function loadAi() {
  if (!aiModule) {
    try {
      aiModule = await import("./ai.js");
    } catch (e) {
      const err = new Error("Le SDK Firebase n’a pas pu être chargé (connexion Internet requise).");
      err.detail = e && e.message ? e.message : String(e);
      err.code = "SDK_LOAD";
      throw err;
    }
  }
  return aiModule;
}

const BADGES = {
  local: ["local", "Local – traité sur cet appareil"],
  cloud: ["cloud", "Cloud – généré via Firebase AI Logic"],
  unverified: ["unverified", "Source non vérifiée"],
  unavailable: ["unavailable", ""],
  info: ["info", ""],
};

function showAiOutput({ badge, badgeText, text, detail }) {
  const [cls, defaultText] = BADGES[badge];
  $("#ai-output").classList.remove("hidden");
  const b = $("#ai-badge");
  b.className = `badge ${cls}`;
  b.textContent = badgeText || defaultText;
  $("#ai-text").textContent = text || "";
  $("#ai-detail").textContent = detail || "";
}

function updateAiMeta() {
  $("#ai-cloudcount").textContent = `Appels Cloud effectués depuis cette page : ${state.cloudCalls}`;
  if (aiModule && aiModule.appCheckStatus()) {
    $("#ai-appcheck").textContent = `App Check : ${aiModule.appCheckStatus()}`;
  }
}

// Garde-fou : si le texte généré contient une quantité de médicament/insuline, on le masque.
const DOSE_PATTERN = /\b\d+(?:[.,]\d+)?\s*(?:ui|u\.i\.|unit[ée]s?|mg|mcg|µg|comprim[ée]s?|g[ée]lules?)(?![a-zà-ÿ])/i;

function renderGenerated(result) {
  if (DOSE_PATTERN.test(result.text)) {
    showAiOutput({
      badge: "unverified",
      badgeText: "Réponse masquée",
      text: "La réponse générée contenait un élément ressemblant à une quantité de médicament. " +
            "GlucoNote n’affiche jamais de dosage. Relancez la génération ou consultez un professionnel de santé.",
    });
    return;
  }
  showAiOutput({ badge: result.source, text: result.text.trim() });
}

function describeError(err) {
  let hint = "";
  if (err.code === "CLOUD_FAILED" && /app.?check|403|permission/i.test(err.detail || "")) {
    hint = " Vérifiez App Check : il est imposé pour Firebase AI Logic et le jeton Debug doit être enregistré dans la console.";
  }
  return (err.detail ? `Détail technique : ${err.detail}` : "") + hint;
}

function lineFor(m) {
  const flag = m.alert === "low" ? " [sous le seuil d’alerte 0,70 g/L]"
             : m.alert === "high" ? " [au-dessus du seuil d’alerte 3,00 g/L]" : "";
  return `${m.measured_at.replace("T", " ")} | ${m.context_label || m.context} | ${fmtValue(m.value)} g/L${flag}`;
}

const RULES =
  "Règles strictes : tu reformules uniquement les données fournies, sans rien inventer. " +
  "Aucun diagnostic, aucun conseil de traitement, ne mentionne jamais de dose d’insuline ou de médicament. " +
  "Ne dis pas si les valeurs sont bonnes ou mauvaises. Les seuils d’alerte sont décidés par l’application, pas par toi. " +
  "Réponds en français correct, AVEC tous les accents (é, è, à, ç…), en texte brut sans mise en forme (pas de gras, pas de titres markdown).";

async function onSummary() {
  const today = state.measures
    .filter((m) => m.measured_at.startsWith(todayPrefix()))
    .sort((a, b) => a.measured_at.localeCompare(b.measured_at));
  if (!today.length) {
    showAiOutput({ badge: "info", badgeText: "Information", text: "Aucune mesure aujourd’hui : il n’y a rien à résumer. Aucune requête IA n’a été envoyée." });
    return;
  }
  const prompt = `${RULES}\n\nMesures du jour (${today.length}) :\n${today.map((m) => "- " + lineFor(m)).join("\n")}\n\n` +
    "Écris un résumé factuel et bref (3 à 5 phrases) : nombre de mesures, valeur minimale et maximale, " +
    "et l'ordre des contextes. N'ajoute rien d'autre.";

  const btn = $("#btn-summary");
  btn.disabled = true;
  showAiOutput({ badge: "info", badgeText: "En cours", text: "Résumé local en préparation…" });
  try {
    const ai = await loadAi();
    const result = await ai.runLocalSummary(prompt, (p) => {
      $("#ai-text").textContent = `Téléchargement du modèle local : ${Math.round(p * 100)} %`;
    });
    renderGenerated(result);
  } catch (err) {
    const unavailable = err.code === "LOCAL_UNAVAILABLE";
    showAiOutput({
      badge: unavailable ? "unavailable" : "info",
      badgeText: unavailable ? "Local indisponible" : "Erreur",
      text: err.message + (unavailable ? " Aucune donnée n’a été envoyée au Cloud." : ""),
      detail: describeError(err),
    });
  } finally {
    btn.disabled = false;
    updateAiMeta();
  }
}

function buildReportPrompt(report) {
  const { period, stats, measures } = report;
  const lines = [
    RULES,
    "",
    "Tâche : rédige un rapport factuel pour une consultation médicale à partir des données ci-dessous.",
    "Utilise EXACTEMENT les chiffres fournis (ne recalcule rien). Plan :",
    "1) Période ; 2) Résumé chiffré (moyenne, minimum, maximum, nombre de mesures, nombre d'alertes basses et hautes) ;",
    "3) Tendances observées (uniquement si les données le permettent) ; 4) Questions à poser au médecin (3 à 5, neutres, sans proposer de traitement).",
    stats.insufficient
      ? "IMPORTANT : les données sont insuffisantes (moins de 3 mesures). Dis-le clairement et n'énonce aucune tendance."
      : "Si une tendance n'est pas clairement visible dans les données, dis-le.",
    "",
    `Période : du ${period.from.replace("T", " ")} au ${period.to.replace("T", " ")} (${period.days} jours)`,
    `Nombre de mesures : ${stats.count}`,
  ];
  if (stats.count) {
    lines.push(
      `Moyenne : ${fmtValue(stats.mean)} g/L`,
      `Minimum : ${fmtValue(stats.min.value)} g/L (${stats.min.measured_at.replace("T", " ")}, ${stats.min.context})`,
      `Maximum : ${fmtValue(stats.max.value)} g/L (${stats.max.measured_at.replace("T", " ")}, ${stats.max.context})`,
      `Alertes basses (< 0,70 g/L) : ${stats.low_alerts}`,
      `Alertes hautes (> 3,00 g/L) : ${stats.high_alerts}`,
      "",
      "Mesures (ordre chronologique) :",
      ...measures.map((m) => "- " + lineFor({ ...m, context_label: m.context }))
    );
  }
  return lines.join("\n");
}

function askConsent(promptText) {
  return new Promise((resolve) => {
    const dialog = $("#consent");
    $("#consent-data").textContent = promptText;
    dialog.returnValue = "";
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "accept"), { once: true });
    dialog.showModal();
  });
}

async function onReport() {
  const days = $("#report-days").value;
  const btn = $("#btn-report");
  btn.disabled = true;
  try {
    const report = await api(`/api/report-data?days=${encodeURIComponent(days)}`);
    if (!report.stats.count) {
      showAiOutput({ badge: "info", badgeText: "Information", text: `Aucune mesure sur les ${days} derniers jours : il n’y a rien à envoyer. Aucune requête IA n’a été faite.` });
      return;
    }
    const prompt = buildReportPrompt(report);

    // Consentement ponctuel : sans « J'accepte », aucun appel Firebase n'est même initialisé.
    const accepted = await askConsent(prompt);
    if (!accepted) {
      showAiOutput({ badge: "info", badgeText: "Annulé", text: "Envoi annulé. Aucune donnée n’a été envoyée au Cloud." });
      return;
    }

    showAiOutput({ badge: "info", badgeText: "En cours", text: "Génération du rapport Cloud…" });
    const ai = await loadAi();
    state.cloudCalls += 1;
    updateAiMeta();
    const result = await ai.runCloudReport(prompt);
    renderGenerated(result);
  } catch (err) {
    showAiOutput({
      badge: "unavailable",
      badgeText: "Erreur",
      text: err.message || "Erreur inattendue.",
      detail: describeError(err),
    });
  } finally {
    btn.disabled = false;
    updateAiMeta();
  }
}

// ---------- Démarrage ----------
$("#measured_at").value = nowLocalInput();
$("#measure-form").addEventListener("submit", onSubmit);
$("#btn-summary").addEventListener("click", onSummary);
$("#btn-report").addEventListener("click", onReport);
loadMeasures().catch((err) => showFormError(err.message));
