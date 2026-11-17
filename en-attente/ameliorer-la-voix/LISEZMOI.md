# En attente d'intégration : « Améliorer la voix » (débruitage)

Paquet livré par Claude le 17 novembre 2026 (matin), **jamais intégré au code** : le PC n'était pas
connecté pendant le travail. Il a seulement été enregistré tel quel dans Git (commit « Améliorer la
voix », 17/11, 12 h 17), d'abord dans `Claude outputs/`, rangé ici le 17/11 au soir.

Description complète, mesures et questions ouvertes : doc du projet Claude « ClipIA »,
`clipia-23-ameliorer-la-voix.md`.

## Contenu de `ameliorer-la-voix-2026-11-17.zip` (24 fichiers, arborescence du projet)

- **Nouveaux** (copiables tels quels) : `src/lib/audio/denoise.ts`, `voice.ts`, `voice-audio.ts`,
  `src/components/studio/VoicePanel.tsx`, `tests/voice.test.ts`, `bench/voice/*` (banc d'essai).
- **Modifiés** : `src/lib/edit-plan.ts`, `src/lib/video/export-clip.ts`, `src/state/project.tsx`,
  `src/state/useLevelPreview.ts`, `src/components/studio/LevelPanel.tsx`, `ExportPanel.tsx`,
  `src/i18n/fr.ts`, `en.ts`, `src/content/help.ts`, `README.md`, `.gitignore`.

## Attention avant d'intégrer

Les fichiers « modifiés » du paquet partent de l'état du 17/11 à 10 h. Depuis, plusieurs d'entre eux
ont changé (recherche IA, analyse visuelle, profil et transparence, rangement du dossier) :
**ne pas les copier par-dessus**, il faut fusionner les changements (demander à Claude).
`README.md` et `.gitignore` du paquet sont périmés : ne pas les reprendre.
Le banc `bench/voice` cite `public/samples/test-parole.mp4.mp4`, renommée `test-parole.mp4` le 17/11.
