// Intégration Firebase AI Logic (SDK JavaScript Web officiel, v13) – côté navigateur uniquement.
// Chargé à la demande (import dynamique). Le SDK est empaqueté en local (static/vendor) :
// aucun CDN, donc le résumé LOCAL peut fonctionner sans connexion Internet.
import {
  initializeApp, initializeAppCheck, ReCaptchaEnterpriseProvider,
  getAI, getGenerativeModel, GoogleAIBackend, InferenceMode,
} from "./vendor/firebase-bundle.js";
import { firebaseConfig, appCheckSiteKey, appCheckDebugToken } from "./firebase-config.js";

// Modèle Cloud documenté (défaut du SDK v13). Modifiable ici si Google le remplace.
const CLOUD_MODEL = "gemini-3.5-flash-lite";

export class AiError extends Error {
  constructor(code, message, detail = "") {
    super(message);
    this.code = code; // NOT_CONFIGURED | LOCAL_UNAVAILABLE | CLOUD_FAILED
    this.detail = detail;
  }
}

const isPlaceholder = (v) => !v || String(v).startsWith("REMPLACER");

export function isConfigured() {
  return !isPlaceholder(firebaseConfig.apiKey) && !isPlaceholder(firebaseConfig.appId);
}

let cached = null;

function getFirebase() {
  if (cached) return cached;
  if (!isConfigured()) {
    throw new AiError(
      "NOT_CONFIGURED",
      "Firebase n’est pas configuré.",
      "Renseignez static/firebase-config.js (voir README, étape « Configuration Firebase »)."
    );
  }
  const app = initializeApp(firebaseConfig);

  let appCheck = "non configuré (clé Fraud Defense manquante dans firebase-config.js)";
  if (!isPlaceholder(appCheckSiteKey)) {
    try {
      const local = ["127.0.0.1", "localhost"].includes(location.hostname);
      if (local) {
        // Fournisseur Debug : à définir AVANT initializeAppCheck (doc officielle App Check).
        self.FIREBASE_APPCHECK_DEBUG_TOKEN = appCheckDebugToken || true;
      }
      initializeAppCheck(app, {
        provider: new ReCaptchaEnterpriseProvider(appCheckSiteKey),
        isTokenAutoRefreshEnabled: true,
      });
      appCheck = local
        ? "initialisé (fournisseur Debug – le jeton affiché dans la console du navigateur doit être enregistré)"
        : "initialisé (Fraud Defense / reCAPTCHA Enterprise)";
    } catch (e) {
      appCheck = "erreur d’initialisation : " + (e && e.message ? e.message : e);
    }
  }

  const ai = getAI(app, { backend: new GoogleAIBackend() });
  cached = { app, ai, appCheck };
  return cached;
}

export function appCheckStatus() {
  return cached ? cached.appCheck : null;
}

/** Résumé LOCAL : ONLY_ON_DEVICE, jamais de repli Cloud. Fonctionne hors ligne si le modèle est déjà téléchargé. */
export async function runLocalSummary(prompt, onProgress) {
  const fb = getFirebase();

  // Pré-vérifications Chrome (API Prompt). Sans elles, on dit clairement que le local est indisponible.
  if (typeof globalThis.LanguageModel === "undefined") {
    throw new AiError(
      "LOCAL_UNAVAILABLE",
      "Modèle local indisponible sur ce navigateur/appareil.",
      "L’API Prompt de Chrome (LanguageModel) est absente. Il faut Chrome Desktop 139+ avec le flag activé."
    );
  }
  try {
    const availability = await globalThis.LanguageModel.availability();
    if (availability === "unavailable") {
      throw new AiError(
        "LOCAL_UNAVAILABLE",
        "Modèle local indisponible sur ce navigateur/appareil.",
        "Chrome indique : unavailable (matériel, espace disque ou configuration non compatibles)."
      );
    }
    if (availability === "downloadable" && !navigator.onLine) {
      throw new AiError(
        "LOCAL_UNAVAILABLE",
        "Modèle local indisponible sur ce navigateur/appareil.",
        "Le modèle n’est pas encore téléchargé et vous êtes hors ligne. Connectez-vous à Internet une première fois pour le télécharger (plusieurs minutes), ensuite il fonctionnera sans connexion."
      );
    }
  } catch (e) {
    if (e instanceof AiError) throw e;
    // availability() a échoué : on laisse le SDK trancher via ONLY_ON_DEVICE.
  }

  try {
    // getGenerativeModel + initializeDeviceModel doivent être appelés suite à une interaction (clic).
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
      "Modèle local indisponible sur ce navigateur/appareil.",
      e && e.message ? e.message : String(e)
    );
  }
}

/** Rapport CLOUD : ONLY_IN_CLOUD, à n'appeler qu'après consentement explicite. */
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
    // ONLY_IN_CLOUD n'utilise jamais le modèle local : un appel réussi est bien un appel Cloud.
    // On ne rétrograde en « non vérifiée » que si le SDK annonce explicitement ON_DEVICE.
    const source = result.response.inferenceSource;
    return {
      text: result.response.text(),
      source: source === "ON_DEVICE" ? "unverified" : "cloud",
    };
  } catch (e) {
    throw new AiError(
      "CLOUD_FAILED",
      "Le rapport Cloud n’a pas pu être généré.",
      e && e.message ? e.message : String(e)
    );
  }
}
