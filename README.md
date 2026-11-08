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
