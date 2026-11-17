# Clips Studio (ClipIA) — Import depuis un drive

Mis à jour le 13 novembre 2026 (18 h 30), relu le 17/11. Pas à pas de configuration (Google Cloud,
Dropbox) : README du dossier, partie « Import depuis un drive ».

## Ce qui est fait
Menu « + » de l'accueil : **Fichiers vidéo**, **Dossier**, **Depuis un drive**. « Depuis un drive » ouvre un sous-menu (au survol, au clic, au doigt, ou avec Entrée / →) : **Google Drive, Dropbox, MEGA**. Le menu s'ouvre vers le haut, au-dessus du bouton « + Importer » (avant le 17/11 au soir, il s'ouvrait vers le bas et obligeait à faire défiler la page sur ordinateur). Sur grand écran le sous-menu s'affiche à droite du menu, aligné sur son bas ; sur petit écran, juste en dessous de « Depuis un drive ». MEGA n'ouvre plus de champ séparé : le cadre de saisie attend le lien (« Collez ici le lien de partage MEGA… », Échap pour annuler) ; un lien collé dans le cadre est importé aussitôt, un lien tapé l'est avec la flèche ou Entrée.
- **Vidéo de test retirée du menu** (13/11 soir). Le fichier `public/samples/demo.mp4` est gardé : il sert à rouvrir les anciens projets qui l'utilisaient (`useResume`) et à la détection de visages.
- **OneDrive retiré** (13/11 soir, décision du porteur : compte Azure avec carte bancaire exigé). Code, textes, aide, README, `.env.example`, `_headers` (form-action) nettoyés ; `onedrive.ts` et `oauth-retour.html` supprimés du PC depuis.
- Chaque service ouvre son **sélecteur officiel** ; la vidéo est téléchargée **par le navigateur** puis ajoutée comme un fichier local. Rien ne passe par nos serveurs : 0 € d'hébergement, 0 € de bande passante.
- Progression dans le bouton principal (« Téléchargement 2/3… 45 % »), bouton **Annuler**, 4 Go maximum par vidéo, doublons évités.
- Code : `src/lib/cloud/` (config, download, google-drive, dropbox, mega), `Composer.tsx`. Tests : `tests/cloud.test.ts`.
- Sans identifiant, un service apparaît « À configurer » en développement et est **masqué** sur le site publié.
- Tuto pas à pas en ligne : https://claude.ai/artifact/A7Tw69MoPrmXJiVsu1hmFP (sa partie OneDrive n'est plus utile).

## Par service
| Service | Méthode | Réglage | État |
| --- | --- | --- | --- |
| MEGA | Lien collé (cadre de saisie ou Ctrl+V), déchiffrement AES dans le navigateur | Aucun | OK |
| Google Drive | Google Picker + autorisation `drive.file` | Clé API + numéro de projet (projet Google `clips-studio`) | Configuré par le porteur le 13/11 |
| Dropbox | Dropbox Chooser, liens directs (4 h) | App key + domaines autorisés | Configuré par le porteur le 13/11 |

## Points d'attention
- Clé API Google : autoriser aussi `https://docs.google.com/*` (sinon « API developer key is invalid »).
- MEGA : liens de fichier seulement (pas de dossier) ; quota de téléchargement gratuit de MEGA.
- Google en mode Test : seuls les utilisateurs test déclarés peuvent autoriser l'accès.
- Pour le site en ligne : variables `NEXT_PUBLIC_GOOGLE_*` et `NEXT_PUBLIC_DROPBOX_APP_KEY` dans Cloudflare Pages avant l'envoi.
