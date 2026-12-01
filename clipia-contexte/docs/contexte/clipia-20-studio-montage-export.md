# Clips Studio (ClipIA) — Studio, montage intelligent, accroche, sous-titres et export

Vérifié dans le code le 13 novembre 2026, mis à jour jusqu'au 17/11 (cadrage par plan 14/11,
sous-titres viraux 15/11, export SRT 16/11). Tout est enregistré dans Git.
Docs liés : découpage en plans/scènes et panneau Montage intelligent → `clipia-21-diviseur-scenes.md` (il fait foi pour les boutons du panneau) ; silences, prises ratées, volume → `clipia-22-son-silences-volume.md` ; amélioration de la qualité → `clipia-24-amelioration-qualite.md` ; partage → `clipia-25-partage-telephone.md`.

## Le clip (format de sortie fixe)
- Toujours **9:16, 1080 × 1920, 15 à 45 s** (`CLIP_SECONDS`, `EXPORT_RESOLUTION`). Aucun choix de format, de durée ni de résolution dans l'interface (le type garde 1:1 et 16:9).
- Clip créé depuis un moment (`clipFromMoment`) : bornes, accroche de l'IA (+ idées), sous-titres (style choisi dans Paramètres › Montage, couleur du karaoké = la dernière choisie), silences, hésitations et prises ratées (calculés ensuite d'après le son), volume harmonisé, puis montage intelligent calculé automatiquement.
- Deux clips ne se chevauchent jamais (`separateMoments`, `overlappingClip`).
- Tous les instants du plan sont en secondes depuis le début de la vidéo source ; l'interface du studio affiche le temps du clip (0:00 = début, passages retirés exclus).

## Studio (`components/studio`)
- **Aperçu** (`CompositionStage`, ou `PreviewStage` tant que le montage n'est pas prêt ; clic = lecture/pause) et **timeline du clip seul** (`Timeline` : bandes = scènes, pointillés = débuts de plans, traits fins = coupes, traits du bas = sous-titres ; clic/glisser, flèches, Début/Fin). Sous la timeline : recherche dans la vidéo (`clipia-12-recherche.md`).
- **Moments forts** (`MomentsPanel`) : liste des clips détectés avec résumé, format, confiance, « Pourquoi cette note ? », textes de publication ; boutons **Exporter** et **Sélectionner**.
- **Éditeur** (`ClipEditor`) : Montage intelligent → Silences et hésitations → Volume harmonisé → Accroche → Sous-titres.
- **Exportation** (`ExportPanel`) : Améliorer la qualité (interrupteur), « Exporter le clip » (Ctrl/⌘+Entrée), progression, annulation, téléchargement automatique, « Télécharger à nouveau », « Partager la vidéo » (si le navigateur sait partager un fichier) ; en bas, boutons discrets « Sous-titres (.srt) » et « Image de couverture » (1/12 : JPEG 1080 × 1920 de l'instant où la réaction de visage est la plus marquée, sinon 1 s après le début, monté comme le clip, accroche affichée, sans sous-titres ; `lib/video/cover.ts`, `exportCover`).
- **Découpage des sous-titres** (1/12) : un sous-titre, une page karaoké/viral ou une ligne de l'accroche ne finit jamais sur un mot-outil (« de », « la », « à »…) quand il tient dans le groupe suivant (`trailingLinks`) ; parole rapide : affiché le temps d'être lu (17 caractères/s), 0,6 s de plus au plus, jamais au-delà du suivant.
- Studio allégé le 14/11 : phrases d'explication retirées ; restent les statuts, erreurs et actions.

## Montage intelligent — cadrage (`src/lib/montage`, moteur 18 : huit styles, personnes suivies, personne qui parle, voir `clipia-28-preferences-montage.md`)
Calcul **dans le navigateur**, gratuit, ouvert à tous les comptes, lancé automatiquement pour chaque clip (`state/useAutoMontage.ts`) ; les montages automatiques d'un moteur plus ancien sont recalculés une fois.
1. **Découpage à deux niveaux** (plans puis scènes) : voir `clipia-21-diviseur-scenes.md`. Incrustations (webcam retirée/remise) signalées à part et utilisées par le cadrage. Observations pour le cadrage à 3 images/s : visages MediaPipe en deux passes, mouvement par zone, contours stables (`analyze.ts`).
2. **Un cadrage optimal par plan** (`analyze.ts` avec `exactShots`, `decide.ts`) :
   - Live avec webcam (`LIVE_MODES`) : webcam visible → **écran partagé** (webcam en haut 42 %, écran en bas ; gros plan sur la webcam s'il n'y a pas la place) ; streamer en plein écran → **plein écran** sur lui ; webcam retirée → **carré flouté**.
   - Autres vidéos (verticale, écran/jeu, podcast, interview, classique) : la composition la mieux notée en moyenne sur le plan.
   - Compositions possibles : plein écran (cadre 9:16 qui suit le sujet), carré flouté, image entière sur fond flouté, écran partagé.
   - Écran partagé, cadre du bas (`geometry.ts`) : hors de la zone de la webcam + 15 % de marge, le plus grand possible, au plus près du centre ; fixe sur tout le passage. `withRangeMode` applique un cadrage choisi à la main à un plan ou à une scène.
   - Rendu (`render.ts`, même fonction pour aperçu, Résultats et export) : **aucune transition** (`GLIDING = false`) : le cadrage change net, pile au changement de plan.
- **Modifier** : panneau Montage intelligent (vignettes 9:16 de chaque plan, quatre cadrages du plan ouvert, corriger une coupure, Recalculer / Nouvelle analyse, Rétablir) : détail dans `clipia-21-diviseur-scenes.md`.
- **Bandes noires incrustées** (moteur 20, 29/11, `letterbox.ts`) : film 2,39:1, vidéo 4:3 ou de téléphone dans un fichier 16:9. Mesurées sur les images déjà lues (lignes ou colonnes noires dans 96 % des images, symétriques, ≥ 4 % de l'image ; ligne de la limite mesurée au sous-pixel), puis chaque cadre reste dans l'image utile (`Composition.picture`) : plein écran réduit à la hauteur utile, Fit et fond flou sans bandes, aussi après un changement de cadrage à la main.
- Cache : mémoire + IndexedDB (clé avec version, fichier, taille, bornes et sensibilité), un calcul à la fois, partagé entre Résultats, studio et export (l'export attend le montage). Un découpage corrigé n'est pas mis en cache.
- Mesure (Chrome, chaîne complète) : 5 à 14 s de calcul pour 22 à 72 s de vidéo.
- Recadrage manuel et cadrage automatique sur visage (`FramingPanel`, `AutoFraming`) : code gardé, **non affiché**.

## Accroche (`lib/video/overlays.ts`, `OverlayHandle.tsx`)
- Texte libre (120 caractères max), idées de l'IA en un clic, durée « Tout le clip » ou « 3 s ».
- Placement automatique (`lib/video/hook-placement.ts`, `autoHookPlacement`, depuis le 26/11) : analyse **tout l'affichage** de l'accroche (une image toutes les 0,25 s du clip monté, silences retirés ; les 3 premières secondes, lues en premier et servant de miniature, comptent double). Pour chaque image, ce qui est montré (plan du montage ou B-Roll) donne des zones à éviter avec un poids : visages (personnes repérées, visage du streamer) très fort ; webcam entière en Gameplay/Screen Share (une grosse accroche ne cache pas le streamer) léger ; centre du jeu ou de l'écran montré, sujet sans visage repéré, centre d'un B-Roll moyen ; sous-titres affichés fort ; interface TikTok/Reels/Shorts (haut 6 %, bas 20 %, boutons à droite) moyen. Et une place idéale : jonction webcam/écran, trait du milieu à plusieurs personnes, haut habituel (12 %) sinon. On essaie chaque hauteur et quatre tailles de texte (100 à 70 %) ; la moins gênante en moyenne gagne (réduire le texte coûte un peu). **Elle garde cette place pendant tout son affichage** (demande du 14/11). Calcul de 2 à 15 ms, une fois par clip (cache). Les repères d'alignement suivent l'image affichée (`splitHookLayout`).
- **Règles fixées par le porteur (26/11)** : l'accroche **ne bouge JAMAIS** pendant un clip (une seule place, calculée sur tout l'affichage) ; en **Gameplay et en Screen Share** elle est **sur la jonction** webcam/écran (celle de la disposition la plus présente) : centrée sur le trait, ou descendue jusqu'à être posée juste dessous quand le visage du streamer est bas dans sa webcam ; le texte rapetisse (jusqu'à 60 %) pour dégager le visage. Écran partagé minoritaire : place libre (coût), qui doit quand même servir le clip.
- **Pas d'accroche** :
  - quand **aucune place fixe ne convient** : la meilleure place dessert plus d'un quart de l'affichage (visage caché à plus de 5 %, sujet supposé à plus de 50 %, sous-titres à plus de 10 %, ou image en Gameplay/Screen Share dont la jonction n'est pas touchée) — ex. cadrages qui alternent sans cesse, Gameplay et Screen Share à parts égales, sous-titres déplacés sur la jonction. Rien n'est dessiné (aperçu, Résultats, export) ; l'onglet Texte l'explique, avec « Afficher quand même » (pose l'accroche à la main à la moins mauvaise place, fixe) ;
  - quand **l'IA n'y voit pas l'intérêt** (`Hook.skip`, voir clipia-10) : texte vide, raison affichée, idées proposées en un clic.
- Déplaçable à la souris dans l'aperçu (`Hook.place`) ; « Replacer automatiquement » n'apparaît qu'après un déplacement.
- Style : texte noir sur bandeau blanc, police TikTok Sans, émojis en couleur collés au mot précédent.
- Tests : `tests/overlays.test.ts` « accroche automatique : … » et « pas d'accroche automatique… » (même place, tout le clip, Gameplay, Screen Share, mélange des deux, cadrages instables, visages / sous-titres / B-Roll / duo) ; `tests/hooks.test.ts` « l'IA ne voit pas l'intérêt… ».

## Sous-titres (`SubtitlesPanel`, `SubtitleTextEditor`, `lib/video/overlays.ts`, `lib/video/viral.ts`)
- **Styles** (choix en 2 × 2 avec une ligne d'explication) : Aucun, Classique (la phrase), **Karaoké** (3 mots au plus, mot prononcé dans une pastille de couleur), **Viral**. Karaoké et Viral sont **ouverts à toutes les offres depuis le 15/11** (droit `karaoke` à vrai dans les trois offres ; le code garde `karaokeAllowed` / `allowedSubtitles` : sans ce droit, ils deviendraient classiques).
- **Couleur du karaoké** : « Couleur du mot prononcé », 8 couleurs (orange de la marque par défaut, jaune, vert, turquoise, bleu, violet, rose, blanc) + « Autre couleur ». Champ `Subtitles.highlight` (« #rrggbb ») ; gardée si l'on change de style ; la dernière couleur choisie sert aux nouveaux clips (préférence `karaokeColor`). Texte noir sur une couleur claire, blanc sinon (`textOn`).
- **Viral** (même dessin pour aperçu, Résultats et export) :
  - pages de 3 mots courts au plus (14 caractères), coupées aux pauses ; texte un peu plus grand (8,8 % du petit côté) ;
  - **mot par mot** : chaque mot apparaît quand il est prononcé (rebond, petite montée, 50 ms d'avance), le mot en cours un peu plus grand ; la page rétrécit et s'efface juste avant la suivante (0,1 s) ; les mots ont leur place définitive dès le début de la page ;
  - **effets discrets** : flottement lent, halo de la couleur du mot, contour noir et ombre douce ;
  - **couleur selon le sens** (lexique FR/EN dans le navigateur, sans IA) : rouge = colère, négatif, haine ; vert = appréciation, positif, encouragements ; jaune = chiffres, argent, mots forts. Contexte : négation (« pas génial » → rouge, « pas mauvais » → blanc, « pas mal » → vert), « nulle part », « IA » seulement en capitales ;
  - **émoji** au-dessus d'un mot fort (😡 👎 🚩 💀 😱 😢 ❌ ❤️ 🔥 🤩 ✨ 😁 😂 🏆 🙏 👏 🎁 💰 🤯 ⚠️ 🤫 ⚡ 💡 💪 🛑 🧠 🎯 🎮 🎵 📱 🤖 🌍 🍔 😴), avec rebond ; place réservée au-dessus du texte ;
  - **sobriété** : une couleur et un émoji au plus par page, un émoji toutes les 1,8 s au plus, le même pas avant 5 s.
- « Générer les sous-titres » si la transcription manque. Coupés aux fins de phrase, aux pauses et à la longueur. Mots retirés (hésitations, prises ratées) masqués.
- Déplaçables à la souris (`Subtitles.place`, par défaut 70 % de la hauteur) ; « Replacer automatiquement » n'apparaît qu'après un déplacement (garde style et couleur).
- **Modifier le texte** : chaque sous-titre corrigeable, minutage mot à mot gardé, texte vide = masqué, « Rétablir l'original ».
- Repères communs accroche/sous-titres : aimantation à 6 px (centre, marges 6 %, haut, jonction webcam, sous le visage, au-dessus des sous-titres, limite basse 80 %…), Alt sans aimantation, flèches au pixel (Maj ×10), Échap annule.
- **Paramètres › Montage** : « Style des sous-titres » (Classique / Karaoké / Viral) pour les nouveaux clips, par défaut Karaoké ; remplace l'ancien interrupteur « Sous-titres karaoké » (relu une fois : non → Classique).
- Émojis dessinés avec les polices d'émojis en premier et une couleur de remplissage pleine (sinon Chrome applique la transparence du remplissage aux émojis).
- Tests : `tests/viral.test.ts` (14), `tests/karaoke.test.ts`, `tests/overlays.test.ts`, `tests/subtitle-edit.test.ts`.
- Limites : lexique de mots, pas une vraie compréhension (ironie, mots rares ou ambigus non colorés ; « terrible », « bien », « monde » laissés de côté exprès).

## Export SRT des sous-titres (`lib/srt.ts`, 16/11)
- **Où** : studio › Exportation, bouton discret « Sous-titres (.srt) » (visible avant, pendant et après l'export) ; Résultats, lien « Sous-titres .srt » sur la carte de chaque clip (avec un compte). Absent si le clip n'a pas de sous-titres ; grisé tant que le calcul des silences est en cours.
- **Contenu = ce qu'affiche le montage** : les mêmes pages que l'image (`captionPages` : la phrase en classique, 3 mots en karaoké/viral), texte nettoyé (`cleanWords`), corrections à la main, mots retirés masqués (`displayClip`). Instants en temps du clip monté (`sourceToOutput`) ; seulement ce qui est visible entre début et fin ; ordre chronologique ; aucun chevauchement ; jamais négatif ni au-delà de la durée ; sous-titre entièrement dans un passage retiré omis.
- **Format** : blocs numérotés, `HH:MM:SS,mmm --> HH:MM:SS,mmm`, une ligne de texte, CRLF, **UTF-8 avec BOM** ; « --> » dans le texte remplacé par « → », espace fine des nombres → espace insécable. Vérifié : ffmpeg le lit comme du SubRip.
- **Nom** : le même que la vidéo (`clipFileStem` dans `edit-plan.ts`) : `video_clip2_9x16_1080p.srt` → VLC le charge tout seul. Dans Résultats, un moment pas encore devenu clip prend le numéro suivant.
- Aucun appel IA, rien d'envoyé. Tests : `tests/srt.test.ts` (12).
- Choix : en karaoké et viral, pages de 3 mots (fidèle à l'image) ; pour des phrases entières, passer le clip en Classique avant de télécharger.

## Export (`lib/video/export-clip.ts`)
- Mediabunny + WebCodecs : MP4 H.264 + AAC (encodeur AAC de secours chargé si besoin), rendu image par image (composition, amélioration de la qualité, accroche, sous-titres, coupes : images re-datées, son coupé en fondu enchaîné par `lib/speech/cut-stream.ts`, volume harmonisé : gain avant les coupes, limiteur après).
- Un export à la fois (file d'attente sur Résultats ; un second export pendant qu'un export tourne est refusé), continue si l'on change de page, annulable, téléchargé automatiquement (sauf export « pour partager »). Notification de fin possible (Paramètres). Les 3 derniers exports sont gardés en mémoire : même clip, mêmes réglages → fichier réutilisé.
- Garde-fous : vérification du H.264 1080p avant (sinon bandeau et export bloqué), alerte mémoire faible (≤ 4 Go), verrou anti-veille de l'écran, son muet signalé si l'audio échoue.
- Navigateurs : Chrome et Edge OK (testés, téléphone compris via le site en ligne) ; Firefox sans encodeur H.264 dans WebCodecs → export impossible (l'export SRT, lui, marche partout) ; Safari non testé.
- Mesures : clip de 60 s en 1080p avec accroche ≈ 15 s (10 Mo) sur le PC du porteur.

## Limites connues du montage
- Pas de détection de l'orateur actif dans un podcast ; un plan = un seul cadrage (pas de gros plan de réaction en cours de plan).
- Cadrage observé à 3 images/s : un plan de moins d'≈ 0,33 s prend le cadrage de son voisin.
- Streamer absent ≥ 2,5 s : peut passer en carré flouté. Changer à la main un passage en écran partagé utilise la webcam principale du clip.
- Accroche automatique : une seule place pour tout le clip ; masquée quand aucune ne convient (voir Accroche) ; position du visage connue par plan (médiane), pas image par image ; image entière (« fit ») supposée en 16:9 ; logo du Brand Kit non pris en compte. La déplacer à la main si besoin.

## Outils de test
`/diagnostic` (encodeurs + « Montage automatique : banc d'essai », avec sensibilité, plans/scènes, rejets et incrustations) ; en développement, `window.__autoMontage(file, début, fin, { fresh: true })` dans la console. Banc du découpage : `bench/` (voir `bench/README.md`, demande ffmpeg). Vidéos de test dans `public/samples` (exclues de GitHub sauf `demo.mp4`, retirées de `out/` à la construction) : `test-live-scenes.mp4`, `test-live-webcam.mp4`, `test-live-webcam-haut-droite.mp4`, `test-live-sans-webcam.mp4`, `test-live.mp4`, `test-parole.mp4` (renommée le 17/11, avant `test-parole.mp4.mp4`), `test-sans-parole.mp4`, `test-telephone.mp4`, `test_visage.MOV` (original téléphone, utilisé par les bancs), `test-visage.mp4`, `test-1h.mp4`.
