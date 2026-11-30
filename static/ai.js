// Firebase AI Logic integration (official Web JavaScript SDK, v13) – browser side only.
// Loaded on demand (dynamic import). The SDK is bundled locally (static/vendor):
// no CDN, so the LOCAL summary can work without an Internet connection.
import {
  initializeApp, initializeAppCheck, ReCaptchaEnterpriseProvider,
  getAI, getGenerativeModel, GoogleAIBackend, InferenceMode,
} from "./vendor/firebase-bundle.js";
import { firebaseConfig, appCheckSiteKey, appCheckDebugToken } from "./firebase-config.js";

// Documented Cloud model (SDK v13 default). Change here if Google replaces it.
const CLOUD_MODEL = "gemini-3.5-flash-lite";

export class AiError extends Error {
  constructor(code, message, detail = "") {
    super(message);
    this.code = code; // NOT_CONFIGURED | LOCAL_UNAVAILABLE | CLOUD_FAILED
    this.detail = detail;
  }
}

// "REMPLACER" is kept so older config files with the French placeholder are still detected.
const isPlaceholder = (v) => !v || /^(REPLACE|REMPLACER)/.test(String(v));

export function isConfigured() {
  return !isPlaceholder(firebaseConfig.apiKey) && !isPlaceholder(firebaseConfig.appId);
}

let cached = null;

function getFirebase() {
  if (cached) return cached;
  if (!isConfigured()) {
    throw new AiError(
      "NOT_CONFIGURED",
      "Firebase is not configured.",
      "Fill in static/firebase-config.js (see README, \"Firebase configuration\" step)."
    );
  }
  const app = initializeApp(firebaseConfig);

  let appCheck = "not configured (Fraud Defense key missing in firebase-config.js)";
  if (!isPlaceholder(appCheckSiteKey)) {
    try {
      const local = ["127.0.0.1", "localhost"].includes(location.hostname);
      if (local) {
        // Debug provider: must be set BEFORE initializeAppCheck (official App Check docs).
        self.FIREBASE_APPCHECK_DEBUG_TOKEN = appCheckDebugToken || true;
      }
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
      appCheck = local
        ? "initialized (Debug provider – the token shown in the browser console must be registered)"
        : "initialized (Fraud Defense / reCAPTCHA Enterprise)";
    } catch (e) {
      appCheck = "initialization error: " + (e && e.message ? e.message : e);
    }
  }

  const ai = getAI(app, { backend: new GoogleAIBackend() });
  cached = { app, ai, appCheck };
  return cached;
}

export function appCheckStatus() {
  return cached ? cached.appCheck : null;
}

/** LOCAL summary: ONLY_ON_DEVICE, never falls back to the Cloud. Works offline if the model is already downloaded. */
export async function runLocalSummary(prompt, onProgress) {
  const fb = getFirebase();

  // Chrome pre-checks (Prompt API). Without them, we clearly say that local mode is unavailable.
  if (typeof globalThis.LanguageModel === "undefined") {
    throw new AiError(
      "LOCAL_UNAVAILABLE",
      "Local model unavailable on this browser/device.",
      "Chrome's Prompt API (LanguageModel) is missing. You need Chrome Desktop 139+ with the flag enabled."
    );
  }
  try {
    const availability = await globalThis.LanguageModel.availability();
    if (availability === "unavailable") {
      throw new AiError(
        "LOCAL_UNAVAILABLE",
        "Local model unavailable on this browser/device.",
        "Chrome reports: unavailable (incompatible hardware, disk space or configuration)."
      );
    }
    if (availability === "downloadable" && !navigator.onLine) {
      throw new AiError(
        "LOCAL_UNAVAILABLE",
        "Local model unavailable on this browser/device.",
        "The model has not been downloaded yet and you are offline. Connect to the Internet once to download it (several minutes); after that it will work without a connection."
      );
    }
  } catch (e) {
    if (e instanceof AiError) throw e;
    // availability() failed: let the SDK decide via ONLY_ON_DEVICE.
  }

  try {
    // getGenerativeModel + initializeDeviceModel must be called following a user interaction (click).
    const model = getGenerativeModel(fb.ai, { mode: InferenceMode.ONLY_ON_DEVICE });
    await model.initializeDeviceModel((p) => onProgress && onProgress(p));
    const result = await model.generateContent(prompt);
    const source = result.response.inferenceSource;
    return {
      text: result.response.text(),
      source: source === "ON_DEVICE" ? "local" : "unverified",
    };
  } catch (e) {
    throw new AiError(
      "LOCAL_UNAVAILABLE",
      "Local model unavailable on this browser/device.",
      e && e.message ? e.message : String(e)
    );
  }
}

/** CLOUD report: ONLY_IN_CLOUD, to be called only after explicit consent. */
export async function runCloudReport(prompt) {
  const fb = getFirebase();
  try {
    const model = getGenerativeModel(fb.ai, {
      mode: InferenceMode.ONLY_IN_CLOUD,
      inCloudParams: {
        model: CLOUD_MODEL,
        generationConfig: { temperature: 0.2, maxOutputTokens: 1500 },
      },
    });
    const result = await model.generateContent(prompt);
    // ONLY_IN_CLOUD never uses the local model: a successful call is indeed a Cloud call.
    // We only downgrade to "unverified" if the SDK explicitly reports ON_DEVICE.
    const source = result.response.inferenceSource;
    return {
      text: result.response.text(),
      source: source === "ON_DEVICE" ? "unverified" : "cloud",
    };
  } catch (e) {
    throw new AiError(
      "CLOUD_FAILED",
      "The Cloud report could not be generated.",
      e && e.message ? e.message : String(e)
    );
  }
}