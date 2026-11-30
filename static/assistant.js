// AI Assistant page: LOCAL summary (Gemini Nano) and CLOUD report (Firebase AI Logic) after consent.
import { $, api, fmtValue, todayPrefix } from "./common.js";

const state = { cloudCalls: 0 };

let aiModule = null;
async function loadAi() {
  if (!aiModule) {
    try {
      aiModule = await import("./ai.js");
    } catch (e) {
      const err = new Error("The Firebase SDK could not be loaded.");
      err.detail = e && e.message ? e.message : String(e);
      err.code = "SDK_LOAD";
      throw err;
    }
  }
  return aiModule;
}

const BADGES = {
  local: ["local", "Local – processed on this device"],
  cloud: ["cloud", "Cloud – generated via Firebase AI Logic"],
  unverified: ["unverified", "Unverified source"],
  unavailable: ["unavailable", ""],
  info: ["info", ""],
};

function showAiOutput({ badge, badgeText, text, detail }) {
  const [cls, defaultText] = BADGES[badge];
  $("#ai-output").hidden = false;
  const b = $("#ai-badge");
  b.className = `badge ${cls}`;
  b.textContent = badgeText || defaultText;
  $("#ai-text").textContent = text || "";
  $("#ai-detail").textContent = detail || "";
  $("#ai-output").scrollIntoView({ behavior: "smooth", block: "nearest" });
}

function updateAiMeta() {
  $("#ai-cloudcount").textContent = `Cloud calls made from this page: ${state.cloudCalls}`;
  if (aiModule && aiModule.appCheckStatus()) $("#ai-appcheck").textContent = `App Check: ${aiModule.appCheckStatus()}`;
}

// Safeguard: if the generated text contains a medication/insulin quantity, hide it.
// (French units are kept in case the model answers in French.)
const DOSE_PATTERN = /\b\d+(?:[.,]\d+)?\s*(?:iu|ui|u\.i\.|units?|unit[ée]s?|mg|mcg|µg|tablets?|capsules?|pills?|comprim[ée]s?|g[ée]lules?)(?![a-zà-ÿ])/i;

function renderGenerated(result) {
  if (DOSE_PATTERN.test(result.text)) {
    showAiOutput({
      badge: "unverified",
      badgeText: "Response hidden",
      text: "The generated response contained something resembling a medication quantity. GlucoNote never displays dosages. Try generating again or consult a healthcare professional.",
    });
    return;
  }
  showAiOutput({ badge: result.source, text: result.text.trim() });
}

function describeError(err) {
  let hint = "";
  if (err.code === "CLOUD_FAILED" && /app.?check|401|403|permission/i.test(err.detail || "")) {
    hint = " Check App Check: the Debug token must be registered in the Firebase console.";
  }
  if (err.code === "SDK_LOAD") hint = " Check that static/vendor/firebase-bundle.js is present.";
  return (err.detail ? `Technical detail: ${err.detail}` : "") + hint;
}

function lineFor(m) {
  const flag = m.alert === "low" ? " [below the 0.70 g/L alert threshold]" : m.alert === "high" ? " [above the 3.00 g/L alert threshold]" : "";
  return `${m.measured_at.replace("T", " ")} | ${m.context_label || m.context} | ${fmtValue(m.value)} g/L${flag}`;
}

const RULES =
  "Strict rules: you only rephrase the data provided, without inventing anything. " +
  "No diagnosis, no treatment advice, and never mention any insulin or medication dose. " +
  "Do not say whether the values are good or bad. Alert thresholds are decided by the application, not by you. " +
  "Reply in correct English, as plain text with no formatting (no bold, no markdown headings).";

async function onSummary() {
  const data = await api("/api/measures?days=2");
  const today = data.measures
    .filter((m) => m.measured_at.startsWith(todayPrefix()))
    .sort((a, b) => a.measured_at.localeCompare(b.measured_at));
  if (!today.length) {
    showAiOutput({ badge: "info", badgeText: "Information", text: "No readings today: there is nothing to summarize. No AI request was sent." });
    return;
  }
  const prompt =
    `${RULES}\n\nToday's readings (${today.length}):\n${today.map((m) => "- " + lineFor(m)).join("\n")}\n\n` +
    "Write a brief, factual summary (3 to 5 sentences): number of readings, minimum and maximum values, and the order of the contexts. Add nothing else.";

  const btn = $("#btn-summary");
  btn.disabled = true;
  showAiOutput({ badge: "info", badgeText: "In progress", text: "Preparing local summary… (the first time, the model may take a few seconds to start)" });
  try {
    const ai = await loadAi();
    const result = await ai.runLocalSummary(prompt, (p) => {
      $("#ai-text").textContent = `Downloading the local model: ${Math.round(p * 100)} %`;
    });
    renderGenerated(result);
  } catch (err) {
    const unavailable = err.code === "LOCAL_UNAVAILABLE";
    showAiOutput({
      badge: unavailable ? "unavailable" : "info",
      badgeText: unavailable ? "Local unavailable" : "Error",
      text: err.message + (unavailable ? " No data was sent to the Cloud." : ""),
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
    "Task: write a factual report for a medical consultation from the data below.",
    "Use EXACTLY the figures provided (do not recalculate anything). Outline:",
    "1) Period; 2) Numerical summary (average, minimum, maximum, number of readings, number of low and high alerts);",
    "3) Observed trends (only if the data allows it); 4) Questions to ask the doctor (3 to 5, neutral, without suggesting any treatment).",
    stats.insufficient
      ? "IMPORTANT: the data is insufficient (fewer than 3 readings). Say so clearly and state no trend."
      : "If a trend is not clearly visible in the data, say so.",
    "",
    `Period: from ${period.from.replace("T", " ")} to ${period.to.replace("T", " ")} (${period.days} days)`,
    `Number of readings: ${stats.count}`,
  ];
  if (stats.count) {
    lines.push(
      `Average: ${fmtValue(stats.mean)} g/L`,
      `Minimum: ${fmtValue(stats.min.value)} g/L (${stats.min.measured_at.replace("T", " ")}, ${stats.min.context})`,
      `Maximum: ${fmtValue(stats.max.value)} g/L (${stats.max.measured_at.replace("T", " ")}, ${stats.max.context})`,
      `Low alerts (< 0.70 g/L): ${stats.low_alerts}`,
      `High alerts (> 3.00 g/L): ${stats.high_alerts}`,
      "",
      "Readings (chronological order):",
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
      showAiOutput({ badge: "info", badgeText: "Information", text: `No readings in the last ${days} days: there is nothing to send. No AI request was made.` });
      return;
    }
    const prompt = buildReportPrompt(report);

    // Consent for every generation: without "I agree", no Firebase call is even initialized.
    const accepted = await askConsent(prompt);
    if (!accepted) {
      showAiOutput({ badge: "info", badgeText: "Cancelled", text: "Sending cancelled. No data was sent to the Cloud." });
      return;
    }

    showAiOutput({ badge: "info", badgeText: "In progress", text: "Generating the Cloud report…" });
    const ai = await loadAi();
    state.cloudCalls += 1;
    updateAiMeta();
    const result = await ai.runCloudReport(prompt);
    renderGenerated(result);
  } catch (err) {
    showAiOutput({ badge: "unavailable", badgeText: "Error", text: err.message || "Unexpected error.", detail: describeError(err) });
  } finally {
    btn.disabled = false;
    updateAiMeta();
  }
}

$("#btn-summary").addEventListener("click", onSummary);
$("#btn-report").addEventListener("click", onReport);