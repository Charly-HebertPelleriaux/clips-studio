# Clips Studio (ClipIA) — Améliorer la voix (débruitage)

Écrit le 17 novembre 2026. **Intégré au site le 22/11** (étape 3 des préférences de montage, `clipia-28-preferences-montage.md`) : fusion faite par Claude, sans recopier les anciens fichiers. Historique ci-dessous gardé pour mémoire. Ancien état : code prêt, pas intégré. L'ordinateur était déconnecté
de Claude pendant le travail : les fichiers ont été livrés dans un paquet (24 fichiers, arborescence
du projet), enregistré tel quel dans Git (commit « Améliorer la voix », 17/11, 12 h 17) puis rangé le
17/11 au soir dans `en-attente/ameliorer-la-voix/ameliorer-la-voix-2026-11-17.zip` (avec un `LISEZMOI.md`).

**Intégration** : décision du porteur d'abord (voir Questions ouvertes). Puis **fusion par Claude**,
pas une simple copie : les 11 fichiers modifiés du paquet (`edit-plan.ts`, `export-clip.ts`,
`project.tsx`, `useLevelPreview.ts`, `LevelPanel.tsx`, `ExportPanel.tsx`, `fr.ts`, `en.ts`, `help.ts`,
`README.md`, `.gitignore`) partent de l'état du 17/11 à 10 h et ont changé depuis (recherche IA,
analyse visuelle, profil, rangement) ; `README.md` et `.gitignore` du paquet sont périmés. Le banc
`bench/voice` cite `test-parole.mp4.mp4`, renommée `test-parole.mp4`. Copie des versions d'avant dans
`archives/avant-voix-<date>/`, puis `bash scripts/sauvegarder.sh "Améliorer la voix"`.

## But
Réduire ventilation, souffle, vent, fond constant, ronflement, petits parasites et bruits ambiants autour de la voix, sans voix métallique, sans consonnes rognées, sans coupure, intonation gardée. Traitement local, aucun envoi, aucun abonnement.

## Choix technique (comparaison complète : `bench/voice/README.md` du paquet)
- **Retenu : moteur maison en JavaScript** (`src/lib/audio/denoise.ts`), 0 octet de modèle, 13 Ko de code : soustraction spectrale douce type OM-LSA (Cohen) + gain Ephraim-Malah ; bruit suivi par ses minimums (±1,1 s) ; rapport voix/bruit estimé dans les deux sens du temps (clip entier connu) ; absence de parole estimée case par case.
- Garde-fous : bruit baissé de 8 dB (Légère), 13 dB (Normale) ou 20 dB (Forte, 26/11) au plus, jamais sous -66 dBFS ; gain lissé là où il n'y a que du bruit ; montée 150 dB/s avant les mots, descente 35 dB/s après (100 dB/s en Forte : le bruit baisse aussi dans les courtes pauses) ; même gain sur tous les canaux ; aucun retard.
- Bruits particuliers : vent (énergie sous 55 Hz en bouffées, graves ≪ 300 Hz atténués seulement pendant la bouffée) ; grondement < 60 Hz ; clics < 2 ms bouchés par prédiction autorégressive.
- Écartés : RNNoise WASM (BSD-3, léger, mais aucun réglage d'agressivité, consonnes rognées ; non mesurable : paquets non installables dans l'espace de Claude) ; DeepFilterNet3 (MIT/Apache, meilleur sur bruits variables mais modèle 8–16 Mo, ≈ 9 s pour 45 s) ; GTCRN (16 kHz seulement) ; Speex ; noiseSuppression du navigateur (micro seulement) ; FFmpeg afftdn/anlmdn (mesurés, moins bons).

## Mesures (banc `bench/voice`, 104 cas : vraie voix de test-parole + 7 bruits fabriqués)
Moyenne des 96 cas bruités, intensité Normale : bruit -9,2 dB (Légère -7,0), voix -0,17 dB (5 % pires tranches -0,6 dB), consonnes 0,00 dB, intonation intacte, STOI +0,008. afftdn (vrai niveau de bruit fourni) : bruit -1,4 dB, consonnes -2,8 dB ; anlmdn : consonnes -10 dB. Bruits variables (brouhaha) : seulement -5 dB (limite connue). Voix propre : quasi intacte. Calcul ≈ 4 s pour 45 s stéréo dans l'espace de Claude (2 cœurs lents), ≈ 80 Mo de mémoire pendant le calcul.

## Intégration prévue
- `Clip.voice = { enabled, strength?, measure? }` (`lib/audio/voice.ts`, `VOICE_ENGINE = 1`). Désactivé par défaut.
- `lib/audio/voice-audio.ts` : lecture de tous les canaux (même décodeur que l'export), son traité gardé en mémoire (2 derniers), partagé entre diagnostic, écoute et export ; `fillProcessed` REMPLACE chaque morceau du son exporté (jamais retraité) ; `VoiceComparison` (écoute avant/après, bascule sans arrêt, voix au même niveau).
- Export (`export-clip.ts`) : débruitage avant le gain ; échec → son d'origine + avertissement ; message « Voix améliorée (bruit baissé d'environ N dB) ».
- **Volume harmonisé** réglé sur le son débruité (`levelAfterVoice`, `effectiveLevel`) : bruit -réduction, voix +variation ; crêtes inchangées. Même calcul à l'export, dans l'aperçu et le panneau Volume.
- Interface : onglet Son du studio (26/11, avant : onglet Exportation), **Améliorer la voix** (`VoicePanel.tsx`) : diagnostic (bruits reconnus, baisse en dB, avertissement si bruit très fort), Réglages : intensité Légère/Normale/Forte, écoute avant/après. Activé et diagnostiqué, le lecteur du studio joue le son traité (celui de l'export, déjà en mémoire, recalé sur la lecture : `lib/audio/preview.ts`) ; le couper rend aussitôt le son d'origine. Textes FR/EN, article d'aide « Améliorer la voix ».
- Cache d'export : le diagnostic n'entre pas dans la signature (réglage et intensité seulement).

## Vérifié / pas vérifié
- Vérifié dans l'espace de Claude : `tests/voice.test.ts` 13/13 (FFT, son propre rendu à l'identique, limite de réduction, consonnes, pas de trou, pas de retard, stéréo, clics, vent vs voix grave, annulation, règles, volume, remplacement idempotent) ; types des modules audio.
- Pas vérifié : types et tests complets sur le PC après fusion, construction Next, export réel dans Chrome, écoute à l'oreille, Safari.

## Intégration du 22/11 (faite)
- Nouveaux fichiers copiés tels quels : `denoise.ts`, `voice.ts`, `voice-audio.ts`, `VoicePanel.tsx`, `tests/voice.test.ts`, banc `bench/voice` (nom de vidéo corrigé en `test-parole.mp4`).
- Fusion des changements du paquet dans le code actuel (calculés contre la version d'origine, commit « Réactions visibles ») : `edit-plan.ts` (`Clip.voice`), `export-clip.ts` (à côté des B-Roll), `project.tsx`, `useLevelPreview.ts`, `LevelPanel.tsx`, `ExportPanel.tsx`, textes FR/EN (section `voice`), articles d'aide « Améliorer la voix ». README et `.gitignore` du paquet non repris (périmés).
- **Préférence** « Réduire les bruits parasites » (Préférences › Audio) : Non (défaut) / Légère / Normale ; les nouveaux clips reçoivent `voice = { enabled, strength }`. La « priorité à la voix d'origine » demandée par le porteur est portée par le moteur (voix intacte) et par l'option Légère (plus d'ambiance gardée), sans réglage en double.
- **Vérifié dans Chrome (navigateur de l'app Claude), 22/11** : export réel de 15 s de `test-parole.mp4`. Voix au même niveau (−14,4 dBFS) dans les trois exports ; fond calme −40,4 → −43,8 (Légère) / −44,9 dBFS (Normale) ; rapport du moteur : bruit baissé de 10,1 / 12,9 dB entre les mots (vent, fond constant, 6 clics) ; durée identique ; calcul 13 s au lieu de 5 s. 13/13 tests. **Pas écouté** (à faire par le porteur).
- Activé par défaut ? Toujours non (décision après écoute).

## Questions ouvertes
- Intégrer maintenant ? Activer par défaut après écoute ? Réservé ou non à Pro/Ultra (proposé : pour tous, coût nul) ?
- Aperçu du studio débruité en direct (AudioWorklet) : pas fait.
- Mode « fort » pour bruits variables (DeepFilterNet ou RNNoise) si le porteur le souhaite.
