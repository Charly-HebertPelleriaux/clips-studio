# clips-studio (nom de code provisoire)

Transformer de longues vidéos en clips courts pour TikTok, Reels et Shorts, directement dans le navigateur.

Le nom affiché dans l'application vient d'un seul fichier : `src/config/product.ts`.
Le nom définitif sera choisi après une recherche d'antériorité à l'INPI.

## État actuel (étape 2, partie 1)

- Page d'accueil (`/`) et studio (`/studio`).
- Import d'une vidéo locale (glisser-déposer ou bouton), ou vidéo de test.
- Timeline, points de début et de fin, liste d'extraits.
- Recadrage 9:16, 1:1, 16:9, cadrage réglable à la souris.
- Export MP4 (H.264 + AAC) en 720p ou 1080p, entièrement dans le navigateur.

Pas encore disponible : sous-titres, IA, comptes, paiement.

## Langues, paramètres et aide (12 novembre 2026)

- **Langue** : interface en français et en anglais. Tous les textes sont dans `src/i18n/fr.ts` et
  `src/i18n/en.ts` (même forme, imposée par TypeScript) ; on les lit avec `t` (`import { t } from "@/i18n"`).
  Choix : automatique (langue du navigateur), ou menu du profil › Langue, ou Paramètres.
- **Menu du profil** (bas de la barre latérale) : Paramètres, Langue, Aide, Mettre à niveau le forfait,
  Se déconnecter (`src/components/layout/AccountMenu.tsx`).
- **Paramètres** (`/parametres`) : langue, apparence (sombre, clair, système), animations, réglages des
  nouveaux clips, notification de fin d'export, compte et déconnexion partout, données du navigateur.
- **Aide** (`/aide`) : manuel d'utilisation, texte dans `src/content/help.ts` (français et anglais).

## Accueil : import des vidéos (13 novembre 2026)

- Au centre de l'accueil, une capsule : **+** (fichiers, dossier, vidéo de test) et le bouton
  principal **Importer une vidéo**, qui devient **Analyser** dès qu'une vidéo est ajoutée.
- Glisser-déposer sur la zone d'import, et coller un fichier (Ctrl+V), restent possibles.
- La partie YouTube (liens, connexion de chaîne, sous-titres) a été retirée : les règles de YouTube
  interdisent de récupérer le fichier d'une vidéo. Elle reste dans l'historique Git (étapes 6.2 à 6.4).

## Import depuis un drive (13 novembre 2026)

Menu **+** › **Depuis un drive** : Google Drive, OneDrive, Dropbox et MEGA. Chaque service ouvre son
propre sélecteur officiel ; la vidéo choisie est téléchargée **par le navigateur** (rien ne passe par
nos serveurs, aucun coût d'hébergement) puis ajoutée comme un fichier de l'ordinateur. 4 Go maximum.
Code : `src/lib/cloud/` ; page de retour de connexion : `public/oauth-retour.html`.

- **MEGA** : rien à configurer. On colle le lien d'un fichier (`mega.nz/file/…#clé`) dans le champ
  qui s'ouvre, ou directement sur l'accueil (Ctrl+V). Le navigateur déchiffre lui-même la vidéo avec
  la clé du lien. Liens de dossier non pris en charge.
- **Google Drive, OneDrive, Dropbox** : chacun demande un identifiant d'application, gratuit, à mettre
  dans `.env.local` (voir `.env.example`) **et** dans les variables de Cloudflare Pages, puis
  redéployer. Sans identifiant, le service apparaît « À configurer » avec `npm run dev`, et il est
  masqué sur le site publié.

### Google Drive (gratuit, sans carte bancaire)

Dans la console Google Cloud, projet `clips-studio` (le client OAuth existe déjà :
`NEXT_PUBLIC_GOOGLE_CLIENT_ID` est dans `.env.local`).

1. API et services › Bibliothèque : activer **Google Picker API** et **Google Drive API**.
2. Identifiants › Créer des identifiants › **Clé API**. Restreindre la clé : sites web
   `http://localhost:3000/*`, `https://clips-studio-e8a.pages.dev/*` et `https://docs.google.com/*`
   (indispensable : la fenêtre de Google vient de là, sinon « API developer key is invalid ») ;
   API : Google Picker API. → `NEXT_PUBLIC_GOOGLE_API_KEY`.
3. IAM et administration › Paramètres : **Numéro du projet** (des chiffres) → `NEXT_PUBLIC_GOOGLE_APP_ID`.
4. Client OAuth existant : origines JavaScript autorisées `http://localhost:3000` et
   `https://clips-studio-e8a.pages.dev`.
5. Écran de consentement OAuth › Accès aux données : ajouter `…/auth/drive.file` (accès aux seuls
   fichiers choisis, autorisation « non sensible »). En mode Test, ajouter les adresses de l'équipe
   comme utilisateurs test.

### Dropbox (gratuit, sans carte bancaire)

1. https://www.dropbox.com/developers/apps › Create app › Scoped access › App folder (aucun accès
   au compte n'est demandé : le sélecteur de Dropbox s'en passe).
2. Onglet Settings › **Chooser / Saver / Embedder domains** : `localhost` et
   `clips-studio-e8a.pages.dev`.
3. **App key** → `NEXT_PUBLIC_DROPBOX_APP_KEY` (jamais l'« App secret »).

### OneDrive (comptes Microsoft personnels)

Attention : Microsoft n'autorise plus l'inscription d'une application avec un simple compte
personnel. Il faut un « annuaire » Microsoft Entra, obtenu en ouvrant un compte Azure gratuit
(vérification par carte bancaire, sans prélèvement). **Décision à prendre avant de le faire.**

1. Portail Azure › Microsoft Entra ID › Inscriptions d'applications › Nouvelle inscription ;
   types de comptes : **Comptes Microsoft personnels uniquement**.
2. Authentification › Ajouter une plateforme › **Application monopage** ; URI de redirection :
   `http://localhost:3000/oauth-retour.html` et `https://clips-studio-e8a.pages.dev/oauth-retour.html`.
3. Autorisations d'API › Microsoft Graph › Déléguées › `Files.Read`.
4. **ID d'application (client)** → `NEXT_PUBLIC_MICROSOFT_CLIENT_ID`.

Les comptes OneDrive professionnels ou scolaires ne sont pas pris en charge pour l'instant.

## Lancer le projet (Git Bash)

```bash
cd ~/Desktop/PROJET/clips-studio
npm install      # une seule fois, ou après un changement de package.json
npm run dev      # puis ouvrir http://localhost:3000
```

Autres commandes :

| Commande | Rôle |
| --- | --- |
| `npm test` | Tests de la logique (recadrage, durées, validation) |
| `npm run typecheck` | Vérifie les types TypeScript |
| `npm run build` | Construit le site statique dans `out/` |

## Organisation du code

```
src/
  app/                 pages (Next.js)
    page.tsx           page d'accueil
    studio/page.tsx    studio
  components/studio/   interface du studio
  lib/
    edit-plan.ts       le « plan de montage » : contrat entre décision (humain ou IA) et exécution
    time.ts            affichage et saisie des durées
    cloud/             import depuis Google Drive, OneDrive, Dropbox et MEGA
    video/
      probe.ts         lecture des infos d'une vidéo
      crop.ts          calcul du recadrage et des tailles de sortie
      export-clip.ts   moteur d'export (Mediabunny / WebCodecs)
public/samples/demo.mp4  vidéo de test (1 min, 1080p)
tests/                 tests unitaires
```

## Navigateurs

L'export utilise WebCodecs : Chrome et Edge récents recommandés. Firefox et Safari restent à tester.

## Mise en ligne de test (Cloudflare Pages, gratuit)

Le site est statique : Cloudflare Pages le construit à chaque envoi sur GitHub (branche `main`).

| Réglage Cloudflare Pages | Valeur |
| --- | --- |
| Commande de construction | `npm run build` |
| Dossier de sortie | `out` |
| Version de Node | fichier `.node-version` (22.23.4, celle de Cloudflare par défaut) |
| Variables (valeurs PUBLIQUES de `.env.local`) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, et celles des drives configurés (voir « Import depuis un drive ») |

Côté Supabase, la même adresse est ajoutée :
- Authentication › URL Configuration › Redirect URLs : `https://<adresse>.pages.dev/**` ;
- Edge Functions › Secrets : `ALLOWED_ORIGINS` = `http://localhost:3000,https://<adresse>.pages.dev`.

Version de test, non indexée (`public/robots.txt` et `X-Robots-Tag` dans `public/_headers`) :
à retirer à l'ouverture au public, qui demande d'abord la structure juridique, Gemini payant,
un service d'envoi d'e-mails et les mentions légales.
