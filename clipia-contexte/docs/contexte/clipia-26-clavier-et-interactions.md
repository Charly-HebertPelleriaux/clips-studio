# Clips Studio (ClipIA) — Clavier, focus et interactions (audit UX des 15-16 novembre 2026)

Enregistré dans Git. Fait foi pour le comportement du clavier ; vérifications à faire par le porteur
dans `clipia-03-a-faire.md`. Banc Chromium avec les vrais composants : **5/14 avant, 14/14 après**.

## Raccourcis (`lib/shortcuts.ts`)
Espace lecture/pause, ← / → ±1 s (Maj ±5 s), Ctrl/⌘+Entrée exporter le clip, « / » aller à l'import, Échap sortir d'un champ ou fermer la couche ouverte, F2 renommer un projet. Flèches (Maj ×10) et Alt pour déplacer l'accroche et les sous-titres. Dans les champs de recherche : ↑ ↓ choisir, Entrée = Retrouver / lancer. Aide (section Raccourcis) à jour en FR et EN.

## Architecture du clavier
- **Un seul écouteur** : `src/state/keyboard.ts`. Ordre de priorité : 1) l'élément qui gère la touche lui-même (preventDefault) ; 2) Échap ferme la couche ouverte la plus récente, une seule (`useDismiss(open, close, { modal })`) ; 3) fenêtre modale ouverte → rien d'autre ; 4) raccourcis des écrans (`useShortcuts(handlers, enabled, priority)`), dernier monté d'abord ; une action qui renvoie `false` laisse la touche passer.
- **Contexte du focus** (`describeFocus` dans `lib/shortcuts.ts`) : champ de saisie, élément natif qui s'active avec Espace, élément ou groupe à flèches (curseur, radio, onglets, menu), menu/fenêtre. L'origine du focus (clic ou clavier) est suivie par `keyboard.ts` : `:focus-visible` ne convient pas, Chrome le rallume dès qu'une touche est pressée.
- Règles : Espace laissé au bouton seulement s'il a été atteint au clavier (après un clic, Espace = lecture) ; flèches laissées aux éléments qui s'en servent ; seules les flèches se répètent (Espace et Ctrl+Entrée maintenus sont avalés) ; rien de global dans un menu ou une fenêtre.
- Comportements communs à toutes les pages : `components/layout/GlobalInteractions.tsx` (monté dans `app/layout.tsx`) — Échap sort d'un champ partout, fichier lâché hors zone d'import ignoré.

## Problèmes corrigés
- Espace après un clic sur la timeline : la page défilait (612 px mesurés) au lieu de lire.
- Après un clic sur un bouton, une option ou un interrupteur, Espace « recliquait » ce bouton → maintenant lecture/pause. ←/→ ne marchaient plus après un clic sur Lecture.
- Espace maintenu faisait défiler la page. Échap pendant le déplacement de l'accroche : géré par la poignée elle-même.
- Deux écouteurs d'Échap (tiroir + connexion) ; menu « + » de l'accueil restait ouvert après Tab ; champ du lien MEGA.
- **Aperçus** : clic sur l'image du studio = lecture/pause (comme les cartes des Résultats ; un clic ou un déplacement sur l'accroche/sous-titres ne compte pas). Résultats : plusieurs aperçus jouaient en même temps → un seul (`lib/playback.ts`), et Espace commande l'aperçu courant.
- **Fenêtre de connexion** : Tab piégé dedans, focus rendu au bouton d'ouverture, raccourcis de la page suspendus. **Tiroir** (téléphone) : focus dedans, rendu au bouton menu. « Pourquoi cette note ? » : Échap ferme, focus rendu au lien.
- **Groupes d'options** (format et durée de l'accroche, cadrage d'un plan, couleur du karaoké, thème) : flèches + un seul arrêt de Tab (`components/ui/radio-group.ts`).
- **Actions involontaires** : « Confirmer » de « Effacer » (Paramètres › Compte) apparaissait à la place exacte du bouton → un double clic effaçait sans confirmer ; il répond après 400 ms, focus sur Annuler, Échap annule. Suppression d'un projet et réanalyse du découpage : focus sur Annuler/Non, Échap annule. Fichier lâché à côté de la zone d'import : le navigateur l'ouvrait à la place du site.
- **Doubles déclenchements** : `exportOne` refuse un second export pendant qu'un export tourne ; Résultats : « Tout exporter » ignoré pendant sa préparation, file dédoublonnée, clip déjà exporté sauté.
- Focus perdu : après « × » d'un fichier (accueil, au clavier), après « Effacer » de la recherche de l'aide.

Tests : `tests/shortcuts.test.ts` (11), `tests/playback.test.ts` (2), `journey`, `subtitle-edit`.
