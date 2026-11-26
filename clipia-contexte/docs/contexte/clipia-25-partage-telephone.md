# Clips Studio (ClipIA) — Partage depuis un téléphone

Ajouté le 16 novembre 2026 (enregistré dans Git). Ce doc était en anglais : traduit le 17/11 pour
rester cohérent avec les autres.

## Ce que voit l'utilisateur
- Sur chaque carte de **Résultats**, la rangée du bas a 3 boutons : **Exporter / Télécharger · Partager · Modifier**. Pas d'icône, pour tenir sur une carte de la taille d'un téléphone.
- **Partager** ouvre un panneau par-dessus l'aperçu :
  1. **Copier le texte de la publication** : TikTok / Reels / Shorts, avec les textes rédigés pendant l'analyse (ou le titre du clip pour les anciennes analyses).
  2. **Envoyer la vidéo** : si le clip n'est pas encore exporté, **Préparer la vidéo** l'exporte *sans la télécharger*. Puis **Partager la vidéo** ouvre le menu de partage du téléphone (TikTok, Instagram, YouTube, messageries…). **Télécharger la vidéo** reste toujours proposé en secours.
- Sur ordinateur (26/11) : **Télécharger et ouvrir TikTok / Instagram / YouTube** télécharge la vidéo, copie tout le texte et ouvre la page d'envoi du réseau en un clic ; il reste à y glisser le fichier. Un site ne peut pas déposer la vidéo lui-même dans cette page : il faudrait les API des réseaux (comptes reliés, serveur, validation par chaque réseau), écartées pour l'instant.
- Studio › Exportation : après l'export, un bouton **Partager la vidéo** apparaît, seulement si le navigateur sait partager des fichiers.
- Les messages ne disent jamais « publié » : « Vidéo envoyée. La publication se termine dans l'application choisie… ». Autres messages : fermé, refusé (toucher à nouveau ou télécharger), déjà ouvert, fichier non partageable.
- Aide : article Export › « Partager depuis un téléphone » (FR/EN). La liste « Exporter, partager ou modifier » de la page Résultats mentionne Partager.

## Technique (`src/lib/share.ts`, `src/components/results/SharePanel.tsx`)
- Web Share niveau 2 : `navigator.canShare({ files })` vérifié d'abord avec un MP4 de test, puis avec le vrai fichier au moment du toucher. `navigator.share({ files: [file] })` est appelé **dans le geste, sans rien attendre avant** (exigence de Safari). Le fichier est donc gardé en mémoire : l'état d'export « terminé » porte `blob`, le même fichier que `url` (aucune mémoire en plus).
- **Le texte n'est pas joint à la vidéo** : sur iPhone, un texte joint fait disparaître plusieurs applications du menu, dont « Enregistrer la vidéo ». TikTok et Instagram l'ignorent de toute façon. Il est copié à part.
- Raisons du secours : `insecure` (page en http), `no-api` (Firefox sur ordinateur, navigateurs intégrés), `no-files` (partage de liens seulement : Firefox Android, iOS < 15). Les navigateurs intégrés (Instagram, TikTok, Facebook, Snapchat…) sont reconnus : on conseille d'ouvrir Safari ou Chrome. On indique où atterrit le fichier téléchargé sur iPhone (Fichiers › Téléchargements → « Enregistrer la vidéo ») et sur Android.
- Résultats : un export lancé « pour partager » ne se télécharge pas automatiquement (`forShare` dans `ResultsBoard`) ; appuyer de nouveau sur Exporter le télécharge normalement.
- Aucun serveur, aucun stockage en plus, aucune connexion aux comptes des réseaux : la vidéo va directement du navigateur au système.
- Vérifié par Claude : types sans erreur nouvelle ; `tests/share.test.ts` (14 : faux iPhone, Android, Firefox, http, iOS 14, gestes stricts de Safari, issues, appareils, navigateurs intégrés). **Pas vérifié** : l'aspect à l'écran et de vrais iPhone ou Android.

## Essais sur téléphone (porteur)
- Utiliser une adresse **https** (site Cloudflare) : sur `http://192.168.x.x:3000`, le téléphone masque le partage. Autre possibilité sur Android : débogage USB + `chrome://inspect` › Port forwarding 3000 → `localhost:3000` sur le téléphone.
- iPhone (Safari) : se connecter, analyser une courte vidéo, Partager › Copier › Préparer › Partager la vidéo → TikTok, Instagram, « Enregistrer la vidéo », Messages. Vérifier aussi que **l'export lui-même marche dans Safari** : l'aide dit encore « Firefox et Safari ne savent pas encore produire ce format », peut-être dépassé (Safari ≥ 16.4 a VideoEncoder) mais jamais vérifié.
- Android (Chrome, puis Samsung Internet) : mêmes étapes ; YouTube et WhatsApp.
- Ouvrir le lien depuis Instagram (navigateur intégré) → message conseillant Safari/Chrome.
- Firefox sur ordinateur : panneau « Partager » → téléchargement avec explication.
