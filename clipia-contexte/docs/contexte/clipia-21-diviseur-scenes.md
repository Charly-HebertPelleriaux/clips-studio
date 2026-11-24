# Clips Studio (ClipIA) — Diviseur de scènes à deux niveaux (moteurs de montage 13 à 15)

Écrit le 14 novembre 2026 après l'audit et la refonte du découpage, complété le même jour (transitions
de direct, moteur 14 ; cadrage par plan et transitions annulées, moteur 15 ; nouveau panneau Montage
intelligent ; boutons simplifiés le soir). Enregistré dans Git. Complète
`clipia-20-studio-montage-export.md` (cadrage, rendu, export) ; **pour les boutons du panneau, ce doc-ci fait foi**.

## Ce qui a changé (audit du moteur 12)
Défauts trouvés dans l'ancien découpage (`scenes.ts`, `observe.ts`) :
- Lecture à 3 images/s seulement, coupures « affinées » ensuite : des changements entre deux images lues étaient ratés ou mal placés, et les fondus placés à ± 0,2 s.
- Un seul seuil sur l'empreinte de couleurs : mouvements de caméra, gestes, zooms et changements de lumière créaient de fausses coupures (≈ 59 sur le banc fabriqué) ; deux angles d'un même lieu (mêmes couleurs) étaient confondus.
- Pas de distinction plan / scène, aucune structure gardée, aucune correction possible, un nouveau calcul effaçait tout.

## Moteur 1 — plans (`src/lib/montage/shots.ts`)
- **Toutes les images** du passage sont lues (Mediabunny `VideoSampleSink.samples`), chacune avec son **vrai instant** (PTS : fréquence variable gérée), réduites à 160 × 90 (luminance 80 × 45, histogramme teinte × saturation 37 cases, grille 16 × 9).
- Comparaison image à image par **blocs (4 × 3) avec recherche de mouvement** (corrélation normalisée : insensible à la luminosité) ; modèle de **mouvement de caméra** (translation + zoom, compensés avant de juger) ; seuils **adaptatifs** (médiane et dispersion du changement habituel sur ± 1 s).
- Rejets justifiés : flash, lumière seule, mouvement, saccade de direct (images répétées), plan trop court sans preuve forte, image aberrante isolée.
- Changements de plan reconnus : coupure franche, fondu au noir / au blanc / fondu, fondu enchaîné, volet, glissé, transitions rapides, **transitions de logiciel de direct** (webcam qui s'agrandit, « stinger » → un seul changement de plan). Chaque changement progressif garde son intervalle (début–fin), utilisé seulement pour placer la coupure.
- **Incrustations** (une zone change seule : webcam retirée/remise) : signalées à part, pas des plans ; elles servent au cadrage.
- Sensibilités : **faible**, **équilibrée** (par défaut), **élevée** (menu « Découpage » : Moins de plans / Équilibré / Plus de plans).

## Moteur 2 — scènes (`src/lib/montage/narrative.ts`)
Chaque plan reçoit un descripteur (palette, répartition de la lumière, disposition, visages) ; les plans sont regroupés par **liens chevauchants** (méthode de Hanjalic) : un plan qui ressemble à un des 2 plans précédents (≤ 30 s) prolonge la scène (champ/contrechamp A-B-A-B = une scène, insert A-X-A aussi). Un fondu pèse pour une séparation. Pas de reconnaissance de personnes ni de sens (pas de modèle lourd : coût et limite de 25 Mo de Cloudflare).

## Moteur 15 — un cadrage optimal par plan (demande du porteur, 14/11)
- `engine.ts` donne au cadrage les plans exacts du diviseur (`analyze(…, { exactShots: true })`) : **chaque plan est jugé seul** et garde ses bornes. Plus de plan court rattaché à son voisin, plus de scène minimale de 2 s, plus de regroupement de plans sans webcam.
- Live : plein écran dès que le gros visage est vu dans le plan (`exactCameraMinSeconds` 0) ; écran seul si le plan dure ≥ 1 s (`exactScreenMinSeconds`), sinon la webcam du plan voisin reste montrée (le repérage des visages rate souvent une image sur deux). Autres vidéos : la composition la mieux notée sur le plan.
- Limite : observations du cadrage à 3 images/s ; deux coupures à moins d'≈ 0,33 s partagent la même observation.
- `MONTAGE_ENGINE` = **18** depuis le 24/11 (huit styles, personnes suivies, personne qui parle ; 16 le 18/11 : compositions à plusieurs personnes et préférences de cadrage : `clipia-28-preferences-montage.md`) : les montages automatiques des versions précédentes sont recalculés une fois ; les montages corrigés à la main sont gardés.

## Transitions annulées (14/11)
`GLIDING = false` (`geometry.ts`) : le cadrage change **toujours net, pile au changement de plan**, dans l'aperçu, Résultats et l'export (`render.ts`, `changeAt`), et l'accroche ne glisse plus (`overlays.ts`). Le code du glissement reste écrit mais n'est plus utilisé. Le bouton « Transition » par plan (`noTransition`, `setShotTransition`) n'est plus affiché ; le champ est gardé pour les anciens projets, sans effet. La timeline ne grise plus les transitions.

## Structure, contrôle qualité, corrections (`structure.ts`, `edit-plan.ts`)
- `Composition.structure` (version 1) : liste chronologique des plans (début, fin, type de changement et son intervalle, confiance, début de scène, « manuel »), sensibilité, images/s.
- Contrôle après chaque découpage (`checkStructure`/`normalize`) : couverture complète du clip, ordre, aucun trou, aucun chevauchement, aucun plan < 0,1 s.
- Corrections non destructives (copie `auto` gardée) : déplacer une coupure d'une image (**la limite de cadrage la suit** : `moveSegmentBoundary`), retirer une coupure (fusion avec le plan précédent), réunir des scènes, « Rétablir ». Des corrections qui s'annulent ramènent exactement l'automatique (`edited` dans `structure.ts`) : « Rétablir » disparaît.
- Retiré de l'interface le 14/11 : créer une scène et placer une coupure à la tête de lecture (`startSceneAt` reste dans le code) ; **« Couper ici » et « Recalculer le cadrage »** (demande du porteur ; `splitShotAt` et l'option `structure` d'`autoMontage` restent dans le code, textes gardés dans `i18n`).
- Un découpage corrigé n'est **jamais** remplacé sans confirmation (« Nouvelle analyse » ou changement du menu « Découpage » → « Remplacer vos corrections du découpage ? »).

## Interface — panneau « Montage intelligent » (`MontagePanel.tsx`, `VerticalFrame.tsx`)
Demande : « épure, tout doit être compréhensible sans explication ».
- Chaque **scène** : « Scène N », ses instants (la lecture se fait dans l'aperçu) ; puis ses **plans en vignettes verticales 9:16** = l'image exportée du plan avec son cadrage (même fonction de dessin que l'aperçu et l'export, `drawSegment`, sur une miniature), avec la durée dessous. Point jaune = coupure incertaine (confiance < 60 %).
- **Plan ouvert** : celui sous la tête de lecture (il suit la lecture) ou celui dont on touche la vignette (la lecture s'y place). Il se déplie sous sa scène : « Plan N », instants, durée ; les **quatre cadrages montrés sur l'image de ce plan** (Écran partagé, Plein écran, Carré flouté, Image entière ; écran partagé grisé sans webcam) ; « [cadrage] pour toute la scène » si la scène a d'autres cadrages.
- **Corriger la coupure** (replié, à partir du plan 2) : « ‹ 1 image », « 1 image › », « Retirer la coupure » sur une seule ligne, trois boutons de même largeur ; « Réunir à la scène précédente » dessous, pleine largeur, sur le premier plan d'une scène.
- **En bas**, pleine largeur : « Recalculer » (devient « Nouvelle analyse » si le découpage est corrigé), avec « Rétablir » à sa gauche (deux colonnes égales) quand le découpage est corrigé. Sans montage : « Montage automatique » en bouton principal. En haut : menu « Découpage ».
- Petits boutons (`chip`) en **pilule** comme les boutons du site, 28 px de haut. La liste défile seule (pas la page) pour garder la scène du plan ouvert visible.
- Miniatures (`lib/video/thumbnails.ts`) : aux **proportions de la vidéo** (160 px sur le grand côté), lues au milieu de chaque plan.
- Timeline : bandes de scènes, pointillés aux débuts de plans. `/diagnostic` : sensibilité, structure, rejets et incrustations. Aide (`content/help.ts`, FR/EN) à jour.
- Vérifié dans Chromium sur un banc (vrais composants et CSS) avant les changements du 14/11 au soir ; ces derniers (boutons) restent à voir dans `npm run dev` (`clipia-03-a-faire.md`).

## Mesures (balayage du 14/11)
Banc `bench/` (ffmpeg, hors site) : 9 vidéos fabriquées + 3 extraits réels annotés à la main (direct Twitch, `test-live-scenes`, vidéo montée). Plans appariés à 0,17 s, scènes à 0,5 s.

| Plans | P | R | F1 | Faux + | Manqués | À l'image près |
|---|---|---|---|---|---|---|
| Fabriquées, ancien moteur | 42 % | 81 % | 55 % | 59 | 10 | — |
| Fabriquées, moteur 13-14 (équilibrée) | 91 % | 94 % | 93 % | 5 | 3 | 100 % |
| Réelles, ancien moteur | 59 % | 89 % | 71 % | 17 | 3 | — |
| Réelles, moteur 13-14 (équilibrée) | 79 % | 96 % | 87 % | 7 | 1 | — |

Scènes (fabriquées) : ancien 34 % / 100 % / F1 51 % ; moteur 13-14 : P 86 %, R 86 %, F1 86 %. Navigateur réel (Chrome sans écran, chaîne complète) : mêmes résultats, 5 à 14 s de calcul pour 22 à 72 s de vidéo. Le moteur 15 ne change pas le découpage (seulement le cadrage). Tests : `montage`, `render`, `structure`, `shots`, `scenes`, `overlays`.

## Limites restantes
- Faux + : rampe de lumière avec mouvement, deux transitions animées d'une vidéo montée, débuts de direct, visage très agrandi qui bouge beaucoup.
- Manqués : séquences très semblables, une coupure juste après un fondu (à la limite du seuil).
- Un graphisme qui reste plus d'une seconde à l'écran reste un plan ; un lieu qui change lentement peut être coupé en deux scènes.
- Après « Rétablir », les limites de cadrage déplacées à la main ne reviennent pas d'elles-mêmes (« Recalculer » refait tout).
- Sans « Recalculer le cadrage » : après des corrections de coupure, le cadrage des plans touchés se change à la main ; « Nouvelle analyse » refait tout mais efface les corrections.
- Le direct `test-live.mp4` commence à 0,033 s : les instants affichés comptent depuis le début du fichier.
