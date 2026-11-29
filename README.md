# GlucoNote Web (MVP)

Carnet de suivi de glycémie : **Python + Flask + SQLite** en local, avec **Firebase AI Logic** (SDK Web) pour deux actions IA.

> GlucoNote est un outil de suivi. Il ne remplace pas un avis médical : aucun diagnostic, aucun dosage de médicament.

## Prérequis
- Windows 10/11, **Python 3.10+** (`py --version`)
- **Google Chrome Desktop 139+** (obligatoire pour le résumé « Local »)
- Connexion Internet pour le rapport Cloud et pour le **premier** téléchargement du modèle local (le SDK Firebase est embarqué dans `static/vendor/`, aucun CDN)

## Installation et lancement (PowerShell)
```powershell
cd gluconote
py -m venv .venv
.\.venv\Scripts\Activate.ps1      # si bloqué : Set-ExecutionPolicy -Scope Process -ExecutionPolicy Bypass
pip install -r requirements.txt
python app.py
```
Ouvrez **http://127.0.0.1:5000** dans Chrome (utilisez toujours `127.0.0.1`, pas `localhost`, pour garder le même jeton App Check).

Sans configuration Firebase, tout le carnet fonctionne (mesures, alertes, historique). Seuls les deux boutons IA affichent un message d'indisponibilité.

## Configuration Firebase (projet `gluconote2026`)
1. Console Firebase > **AI Logic** > *Get started* > fournisseur **Gemini Developer API**.
2. Paramètres du projet > *Vos applications* > ajoutez/ouvrez l'application **Web** > copiez la config dans `static/firebase-config.js` (`apiKey`, `appId`, `messagingSenderId`). Ce ne sont pas des secrets, mais **ne mettez jamais de clé privée** dans le projet.
3. **App Check** (imposé automatiquement sur AI Logic depuis le 2 nov. 2026, sans lui le rapport Cloud échouera) :
   - Console > App Check > Applications > enregistrez l'app Web avec **reCAPTCHA v3** ; collez la clé de site dans `appCheckSiteKey`.
   - Lancez l'app sur `127.0.0.1`, cliquez une fois sur un bouton IA, ouvrez la console du navigateur (F12) : un message `AppCheck debug token: "..."` apparaît.
   - Console > App Check > Applications > menu ⋮ > **Gérer les jetons de débogage** > ajoutez ce jeton. Ne le publiez jamais.

## Activer le modèle local (Gemini Nano dans Chrome)
1. `chrome://flags/#prompt-api-for-gemini-nano-multimodal-input` > **Enabled** > redémarrer Chrome.
2. Console (F12) : `await LanguageModel.availability()` doit renvoyer `available`, `downloadable` ou `downloading`.
3. Si `downloadable` : `await LanguageModel.create()` (téléchargement de plusieurs minutes, espace disque requis).

Si ce n'est pas possible sur votre PC, l'app affiche « Modèle local indisponible sur ce navigateur/appareil » et **n'envoie rien au Cloud**.

## Fonctionnement sans connexion
Télécharger une fois le modèle (étape ci-dessus, avec Internet). Ensuite, coupez le Wi-Fi : « Résumer ma journée » répond toujours, car le calcul se fait sur le PC.

## Scénarios de démonstration
| Action | Résultat attendu |
|---|---|
| Ajouter 1,10 | Dans l'historique, pas d'alerte |
| Ajouter 0,55 | Alerte basse |
| Ajouter 3,40 | Alerte haute |
| Ajouter 0,10 ou 9,00 | Refusé avec message |
| Supprimer puis F5 | La mesure a disparu |
| Résumer ma journée | Badge « Local – traité sur cet appareil » si le modèle local répond, sinon message d'indisponibilité (aucun envoi Cloud) |
| Rapport médecin > Annuler | Aucun appel IA ; compteur « Appels Cloud » reste à 0 |
| Rapport médecin > J'accepte | Rapport + badge « Cloud – généré via Firebase AI Logic » |

Pour prouver l'absence d'appel Cloud : F12 > Réseau, filtrer `generateContent` ; rien ne doit apparaître après « Annuler » ni pendant un résumé local.

## Test automatique de l'API
```powershell
python test_api.py
```

## Fichiers
`app.py` (routes, validation, alertes) · `database.py` (SQLite) · `templates/index.html` · `static/style.css` · `static/app.js` (interface) · `static/ai.js` (Firebase AI Logic) · `static/firebase-config.js` · `test_api.py`

## Règles de sécurité implémentées
- Alertes **codées en Python** (< 0,70 et > 3,00 g/L), indépendantes de l'IA.
- Résumé : `InferenceMode.ONLY_ON_DEVICE` (jamais de repli Cloud). Rapport : `InferenceMode.ONLY_IN_CLOUD` après consentement à **chaque** génération.
- Badge Local/Cloud affiché seulement si `response.inferenceSource` le confirme, sinon « Source non vérifiée ».
- Le consentement montre le texte exact envoyé. Les **notes libres ne sont jamais envoyées**.
- Les prompts interdisent diagnostic et dose ; un garde-fou masque toute réponse contenant une quantité de médicament (ex. « 10 unités »).
- Aucune clé secrète dans le code ; aucun appel IA depuis Flask.

## Limites restantes
- **Non testé avec un vrai projet Firebase** : l'intégration suit la documentation officielle (SDK 13.3.0, mis à jour le 18/11/2026), mais je n'avais ni votre config ni votre Chrome. À valider chez vous.
- Gemini Nano dépend de Chrome Desktop, du matériel et du téléchargement du modèle ; qualité en français variable.
- App Check : code prêt (fournisseur Debug en local), mais **actif seulement une fois la clé reCAPTCHA et le jeton enregistrés**. Pour un usage public, il faudrait un fournisseur de production.
- Modification d'une mesure non implémentée (facultative). Pas de graphiques, comptes, Firestore, synchronisation (hors périmètre).
- Hors ligne : le carnet et le **résumé local** fonctionnent (si le modèle Gemini Nano a déjà été téléchargé). Le rapport Cloud exige Internet.
