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

## Chaîne YouTube (étape 6.2, 12 novembre 2026)

- « + › Connecter ma chaîne YouTube » (ou Paramètres › Compte) : l'utilisateur autorise Clips Studio
  dans la fenêtre de Google, puis voit la liste de ses vidéos (y compris non répertoriées).
- Tout se passe dans le navigateur : l'accès donné par Google dure environ 1 h et reste en mémoire,
  rien n'est enregistré sur nos serveurs. Seuls le nom et l'image de la chaîne sont gardés dans le navigateur.
- Configuration : `bash scripts/configurer-google.sh` (ajoute `NEXT_PUBLIC_GOOGLE_CLIENT_ID`, valeur
  PUBLIQUE, dans `.env.local`). Le code secret du client Google n'est jamais utilisé.
- Code : `src/lib/youtube-account.ts` (API YouTube), `src/lib/google-identity.ts` (fenêtre de Google),
  `src/state/youtube.tsx`, `src/components/youtube/YouTubeDialog.tsx`.
- Étape 6.3 : un lien collé est vérifié avec la chaîne connectée (videos.list, 1 unité de quota) ;
  une vidéo de la chaîne est marquée « Votre vidéo » (même privée). Accès expiré : « Reprendre l'accès »
  sous le lien. « Ajouter » dans la liste des vidéos place la vidéo dans la barre d'import.
- Étape 6.4 : pour une vidéo de la chaîne, « Analyser » récupère ses sous-titres (captions.list
  50 unités + captions.download 200 unités), les convertit en transcription mot par mot
  (`src/lib/youtube-captions.ts`) et les garde dans le navigateur (clé `youtube:<id>`). Aucun son
  envoyé, aucune minute d'IA. L'analyse des moments à partir de ce texte arrive à l'étape 6.5.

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
| Variables (valeurs PUBLIQUES de `.env.local`) | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `NEXT_PUBLIC_GOOGLE_CLIENT_ID` |

Côté Supabase, la même adresse est ajoutée :
- Authentication › URL Configuration › Redirect URLs : `https://<adresse>.pages.dev/**` ;
- Edge Functions › Secrets : `ALLOWED_ORIGINS` = `http://localhost:3000,https://<adresse>.pages.dev`.

Version de test, non indexée (`public/robots.txt` et `X-Robots-Tag` dans `public/_headers`) :
à retirer à l'ouverture au public, qui demande d'abord la structure juridique, Gemini payant,
un service d'envoi d'e-mails et les mentions légales.
