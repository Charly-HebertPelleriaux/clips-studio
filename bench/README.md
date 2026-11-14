# Banc d'essai du diviseur de scènes

Mesure la qualité du découpage (moteur 1 : plans, moteur 2 : scènes) sur des vidéos dont on connaît
la bonne réponse (« vérité terrain »). Outil de développement seulement : rien ici n'est utilisé par
le site. Il faut **ffmpeg** installé sur le PC.

## 1. Vidéos fabriquées (9 cas d'essai)

Interview à plusieurs angles, caméra qui bouge, beaucoup de mouvement humain, changements de
lumière, fondus, film à nombreux plans, plusieurs lieux, séquences qui se ressemblent, fréquence
d'images variable. Elles sont fabriquées à partir des vidéos de `public/samples` :

```bash
npx tsx bench/generer.ts
npx tsx bench/evaluer.ts bench/videos ancien,nouveau balanced
```

## 2. Vraies vidéos annotées à la main

Les annotations sont dans `bench/annotations`. Extraire les vidéos correspondantes :

```bash
mkdir -p bench/reel
ffmpeg -i public/samples/test-live.mp4 -t 72 -an -c:v copy bench/reel/direct.mp4
cp public/samples/test-live-scenes.mp4 bench/reel/live-scenes.mp4
ffmpeg -ss 60 -i public/samples/test-parole.mp4.mp4 -t 40 -an -r 30 -c:v libx264 -crf 18 bench/reel/monte.mp4
cp bench/annotations/*.json bench/reel/
npx tsx bench/evaluer.ts bench/reel nouveau balanced
```

Les temps des annotations comptent depuis la première image de chaque extrait.

## Lire les résultats

Un fichier `resultats-….md` est écrit dans le dossier des vidéos. Pour chaque vidéo :

- **P (précision)** : part des changements trouvés qui sont vrais (peu de faux découpages = P haut).
- **R (rappel)** : part des vrais changements qui ont été trouvés (peu d'oublis = R haut).
- **F1** : les deux à la fois (moyenne harmonique).
- **Faux +** : découpages inventés (avec leurs instants) ; **Manqués** : changements oubliés.
- **À l'image près** : part des coupures franches trouvées exactement sur la bonne image.

Un changement trouvé compte comme juste s'il tombe à moins de 0,17 s (plans) ou 0,5 s (scènes)
du vrai, ou dans l'intervalle d'une transition progressive.

Les dossiers `bench/videos` et `bench/reel` ne sont jamais envoyés sur GitHub (trop lourds).
