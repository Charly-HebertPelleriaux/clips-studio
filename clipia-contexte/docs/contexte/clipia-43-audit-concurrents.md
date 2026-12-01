# Clips Studio (ClipIA) — Audit de huit projets concurrents open source

Écrit le 1er décembre 2026. Dossier examiné : `ClipsStudio_concurrent_opensource/` (neuf dépôts ;
SupoClip, déjà audité le 29/11, voir `clipia-42-audit-supoclip.md`). Le dossier est dans le projet
mais exclu de TypeScript (`tsconfig.json`) ; il n'est pas suivi par Git.

## Licences : ce qui peut être repris
| Dépôt | Licence | Reprise possible |
| --- | --- | --- |
| AI-Youtube-Shorts-Generator (Python, 1 400 lignes) | MIT | code, avec mention |
| AutoClip (Python + Tauri, ≈ 100 000 lignes) | MIT | code, avec mention |
| BridgeClip (Electron + Python) | MIT | code, avec mention |
| Chopify (Python) | MIT | code, avec mention |
| ShortsFlow (Python) | MIT | code, avec mention (déjà cité dans `sentences.ts`) |
| Clips Kitty (dépôt `clips-studio-main`, Python) | AGPL-3.0 | idées seulement (l'AGPL imposerait d'ouvrir le code du site) |
| HotClip (Electron, TypeScript) | AGPL-3.0 | idées seulement |
| OpenShorts (Python + React) | licence commerciale | idées seulement |

Aucune ligne n'a été copiée : les règles retenues sont réécrites en TypeScript pour le navigateur ;
la source de chaque idée est citée en commentaire.

## Ce que font ces projets (vérifié dans le code)
- **Tous** : application de bureau ou serveur (Python, FFmpeg, Whisper local ou fournisseur, modèle
  de langue au choix). Rendu FFmpeg sur la machine, souvent téléchargement YouTube/Twitch.
- **AutoClip** : bornes en deux passes (règles, puis IA pour les cas douteux) ; une question en fin
  de clip suivie de la suite de la conversation est retirée (`boundaries.py`) ; mise en page des
  sous-titres par propositions, jamais de mot-outil en fin de ligne (`caption_layout.py`) ;
  cadrage par plan avec YuNet, personne qui écoute montée en entier ; couvertures et titres
  dessinés ; rediffusions OBS/Twitch ; publication.
- **BridgeClip** : planification par OpenRouter, relecture « Jev » par l'IA (seuils d'acceptation),
  mise en page tête parlante / deux personnes / écran + webcam, sous-titres ASS en couches,
  **export accéléré 1× à 2×** (hauteur de voix gardée), automatisations et publication (Zernio).
- **Chopify** : notation par heuristiques (sommes cumulées pour noter toute fenêtre en temps
  constant), type de vidéo détecté (podcast, jeu, film…), **transcription locale qui saute les
  passages silencieux**, recherche sémantique (Ollama), découpage en direct d'un stream.
- **HotClip** : détection par l'IA avec relecture, recadrage « ne bouge que s'il le faut »
  (verrouillé / panoramique / suivi), sous-titres coupés après les particules, maintien de 0,8 s
  au plus après le dernier mot, -14 LUFS, contrôle qualité du rendu (écran noir, image figée, coupe
  dans un mot), discussion du live comme signal, correction d'image seulement si la source est
  nettement sombre ou terne.
- **OpenShorts** : Gemini Flash-Lite pour choisir, placement de l'accroche hors des visages,
  « punch-in » sur les temps forts, accroche réécrite d'après l'écran, miniatures générées par IA,
  doublage ElevenLabs, publication (Upload-Post).
- **ShortsFlow** : bornes sur des phrases, rapport de qualité sans annotation humaine
  (`clip_quality.py`), personne qui parle pondérée par le son.
- **Clips Kitty** : fusion de signaux (texte, son, image, chat, courbe « most replayed »), voix
  d'une seconde personne colorée dans les sous-titres (modèles pyannote/WeSpeaker), sports.
- **AI-Youtube-Shorts-Generator** : un appel d'IA par tranche de 20 min ; rien que Clips Studio n'ait.

## Comparaison et priorités
| Sujet | Concurrent | Clips Studio avant | Décision |
| --- | --- | --- | --- |
| Question finale dont la réponse suit aussitôt mais ne tient pas | retirée (AutoClip) | gardée comme fin : le clip coupait avant la réponse | **Critique — intégré** |
| Sous-titre ou ligne qui finit sur « de », « la », « à »… | jamais (AutoClip, HotClip) | coupure à la longueur, n'importe où | **Élevée — intégré** (sous-titres, pages karaoké/viral, lignes de l'accroche) |
| Parole rapide : sous-titre trop bref pour être lu | maintien jusqu'à 0,7–0,8 s | disparaît avec la voix | **Intermédiaire — intégré** (temps de lecture, 0,6 s au plus) |
| Image de couverture | couvertures dessinées (AutoClip), miniatures IA (OpenShorts) | aucune | **Élevée — intégré**, sans IA : instant le plus expressif (réactions déjà mesurées) + accroche |
| Export accéléré (1,1× à 2×) | BridgeClip | non | Intermédiaire — non intégré : touche export, aperçu, timeline, SRT, B-Roll ; un réglage de plus ; le son est aujourd'hui gardé intact par principe |
| Correction d'image des sources sombres ou ternes | HotClip | non | Intermédiaire — à étudier : mesurable dans le moteur de montage, mais risque d'abîmer un plan volontairement sombre |
| Transcription qui saute les silences | Chopify | tout le son envoyé à Groq | Faible : le quota se compte sur la durée de la vidéo ; gain réel seulement sur les longs passages muets |
| Couleur pour une seconde voix dans les sous-titres | Clips Kitty | non | Faible : modèles à ajouter (≈ 30 Mo), erreur très visible sur un clip solo |
| Contrôle qualité du rendu (écran noir, image figée) | HotClip | non | Faible : export dans le navigateur, sources déjà vérifiées à l'import |
| Rapport de qualité des clips sans annotation | ShortsFlow | bancs dans /diagnostic, tests | Faible |
| Recherche « approchante » (mot mal transcrit) | HotClip | tolérances (accents, ponctuation) + recherche IA | Faible |
| Silences : couper seulement si le son est calme | HotClip, Clips Kitty | déjà : parole délimitée par le son, contrôle de chaque coupe | Rien à faire (Clips Studio plus fin) |
| Volume -14 LUFS, marge après le dernier mot, abréviations (« M. ») | tous | déjà | Rien à faire |
| Placement de l'accroche hors des visages, punch-in | OpenShorts | déjà (`hook-placement.ts`, `punch.ts`) | Rien à faire |
| Relecture des bords par l'IA, second classement | AutoClip, BridgeClip, Clips Kitty | règles locales, 1 appel | Écarté (coût, principe d'un seul appel) |
| Direct OBS/Twitch, discussion du live, publication directe | AutoClip, Chopify, HotClip, OpenShorts | non | Hors sujet (site web) ou déjà écarté (`clipia-02`) |
| Doublage, acteurs IA, vidéos générées | OpenShorts, ShortsFlow | non | Écarté (coût, pas la vocation) |

## Ce qui a été intégré (1/12)
- **Question qui ouvre l'échange suivant** (`tidyBounds`, `lib/ai/editorial.ts`) : sans réponse
  prise, une question finale est retirée quand la parole reprend dans les 1,2 s (le clip coupait
  avant la réponse) ; suivie d'un silence, elle conclut et reste. Toujours si le clip garde 60 %
  de sa durée et sa durée minimale.
- **Mots-outils** (`trailingLinks`, `lib/ai/sentences.ts`) : liste `DANGLING` complétée (« ce »,
  « mes », « je », « en », « chez »…). Un groupe qui finit sur un ou deux mots-outils sans
  ponctuation les passe au suivant, s'ils y tiennent : sous-titres (`buildCues`), pages karaoké et
  viral (une page en garde deux), lignes de l'accroche (`wrapText`). « là » et « où » ne comptent pas.
- **Temps de lecture** (`buildCues`) : un sous-titre reste affiché le temps d'être lu
  (17 caractères par seconde), 0,6 s de plus au plus, jamais au-delà du suivant.
- **Image de couverture** (`lib/video/cover.ts`, `exportCover` dans `export-clip.ts`, bouton du
  studio › Exportation) : JPEG 1080 × 1920 de l'instant où la réaction de visage est la plus
  marquée (sinon 1 s après le début, jamais dans un passage retiré), monté comme le clip (cadrage,
  bandes noires, logo du Brand Kit), accroche affichée, sans sous-titres. Rien d'envoyé.
- Tests : `tests/editorial.test.ts`, `tests/transcript.test.ts`, `tests/overlays.test.ts`,
  `tests/cover.test.ts` (661 au vert). Construction au vert. Couverture vérifiée dans le navigateur
  sur une vraie vidéo (page temporaire supprimée ensuite) : 1080 × 1920, 1,4 s. Studio connecté non
  vérifié à l'écran (compte nécessaire). Anciennes versions : `archives/avant-audit-concurrents-2026-12-01/`.
