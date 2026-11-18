# Clips Studio (ClipIA) — Préférences de montage (et Brand Kit à venir)

Écrit le 18 novembre 2026. Demande du porteur : un bouton « Préférences » à côté de l'import, pour
que l'IA adapte les montages aux goûts de l'utilisateur (cadrage, audio, contenu), avec des
préférences gardées dans le compte et modifiables pour une seule vidéo ; puis un Brand Kit.

## Décisions du porteur (18/11)
- Préférences d'abord, Brand Kit ensuite (il réutilisera la même base : compte, réglages par vidéo).
- **Musique de fond et effets sonores : reportés** (aucune source légale et gratuite par API ; Pixabay
  n'a pas d'API pour la musique). La section Audio propose ce qui existe ou sera intégré.
- Brand Kit : introduction et conclusion en **cartons générés** (logo + texte sur la couleur, 1 à 2 s),
  pas de vidéos importées.
- **Un seul endroit** pour les réglages de montage : la fenêtre Préférences. Paramètres › Montage
  n'est plus qu'un lien qui l'ouvre.

## Étape 1 (faite le 18/11) : la base
- **Fenêtre** `src/components/preferences/PreferencesDialog.tsx` : bouton « Préférences » à côté
  de « + Importer » (cadre de l'accueil) et dans Paramètres › Montage. Onglets Audio (silences et
  intensité, volume harmonisé) et Contenu (sous-titres et couleur du karaoké, accroche affichée et
  durée Tout le clip / 3 s / 5 s, B-Roll, analyse visuelle). Tout s'applique dès le changement.
  Lignes partagées avec Paramètres : `src/components/ui/SettingRow.tsx`.
- **B-Roll** : l'interrupteur sous le cadre de l'accueil est retiré (fichier BrollToggle supprimé) ;
  le réglage est dans Préférences › Contenu, avec la recommandation ; fonctionnement inchangé
  (`brollAuto`, clips marqués « à illustrer », useAutoBroll).
- **Deux familles de préférences** (`src/lib/preferences.ts`) : l'affichage (langue, thème,
  animations, contraste, notification) reste propre à chaque appareil ; le **montage**
  (`EDITING_KEYS`) suit le compte. Valeurs relues toujours contrôlées (`cleanEditing`).
- **Compte** : table `editing_preferences` (une ligne par compte, RLS, migration
  `20261118090000_preferences_montage.sql`), `src/lib/cloud-preferences.ts`,
  `src/state/preferences-sync.tsx` (sous AuthProvider). À la connexion, le compte fait foi ; compte
  vide → les préférences du navigateur y sont envoyées ; ensuite chaque changement part au compte
  une seconde après le dernier. Sans compte : le navigateur seul. Table absente : rien ne casse
  (le navigateur reste la référence, message dans la console).
- **Réglages par vidéo** (onglet « Cette vidéo », visible quand des vidéos sont ajoutées et pas
  encore analysées, ou qu'un projet est ouvert) : seuls les réglages qui diffèrent sont gardés
  (`changeOverride`), avec « Propre à cette vidéo · Rétablir » et « Tout rétablir » ; point orange
  sur le bouton. Avant l'analyse ils accompagnent le fichier (`lib/video-preferences.ts`), puis
  passent au projet (`ProjectState.prefsOverride`), gardé dans l'historique et dans le compte
  (champ `preferences` de `projects.data`, contrôlé à la relecture). L'accord pour l'analyse
  visuelle reste un réglage du compte (jamais par vidéo). **Les préférences générales ne sont jamais
  modifiées par ces réglages** (vérifié dans le navigateur le 18/11).
- **Effet** : `useEditingPreferences` (préférences générales + réglages de la vidéo) est lu à la
  création des clips (`useMomentClips` → `clipFromMoment` : silences, volume, sous-titres, accroche
  `hookPrefs`, B-Roll). Studio : durée d'accroche 3 s ou 5 s ajoutée.
- Tests : `tests/preferences.test.ts` (valeurs par défaut, contrôle, réglages par vidéo, connexion,
  accroche, projet dans le compte).

## Étapes suivantes (non faites)
2. **Cadrage** : styles autorisés / exclus / par défaut / choix de l'IA, transmis au moteur
   (`lib/montage/decide.ts` : exclusion = obligatoire, défaut = simple bonus). Correspondance avec
   l'existant : Fill = `full`, Fit = `fit` (et `square`), Gameplay et Screen Share = `split`
   (webcam en haut, écran en bas) selon la nature détectée. **Split / Three / Four** (2 à 4
   personnes empilées) n'existent pas : nouvelles compositions dans le moteur (une zone par visage,
   par plan), aperçu et export. Aperçus visuels de chaque style dans la fenêtre.
3. **Audio** : réduction des bruits parasites (intégrer « Améliorer la voix », `clipia-23`),
   priorité à la voix. Musique et effets : reportés.
4. **Analyse IA** : préférences transmises à l'analyse des moments forts (rythme posé / dynamique,
   ton de l'accroche…) comme indications, distinctes des exclusions obligatoires.
5. **Brand Kit** : plusieurs identités (logo PNG/WebP dans le compte, couleurs, police choisie dans
   une liste fournie avec le site pour garantir l'export, styles de sous-titres et d'accroche,
   position du logo, filigrane, cartons d'introduction et de conclusion), aperçu immédiat, choix
   par projet, modification ponctuelle sans toucher au modèle.
