// Configuration WEB du projet Firebase « gluconote2026 ».
// Ces valeurs ne sont PAS des secrets (elles identifient le projet), mais elles doivent être
// copiées depuis la console Firebase : Paramètres du projet > Général > Vos applications > Application Web > Config.
// Ne mettez jamais de clé privée ici (pas de compte de service, pas de clé admin).
export const firebaseConfig = {
  apiKey: "AIzaSyCFuHPfOp8TnIkGmJ203MYhHJAP6l9xrT8",
  authDomain: "gluconote2026.firebaseapp.com",
  projectId: "gluconote2026",
  storageBucket: "gluconote2026.firebasestorage.app",
  messagingSenderId: "27878247226",
  appId: "1:27878247226:web:8589b16a0f870ed73a1e03",
};

// App Check (obligatoire pour Firebase AI Logic depuis le 2 nov. 2026).
// Clé de site reCAPTCHA v3 enregistrée dans Console > App Check > Applications.
// En local (127.0.0.1) le fournisseur Debug est activé automatiquement : voir README.
export const appCheckSiteKey = "6LcK9jguAAAAANKaBPp7mDtySVOULsgg_YfVnA8S";

// Optionnel : jeton Debug fixe (UUID) déjà enregistré dans la console. Laisser vide pour en générer un.
export const appCheckDebugToken = "09e1eb71-868e-4473-89f1-1642fd1be39f";
