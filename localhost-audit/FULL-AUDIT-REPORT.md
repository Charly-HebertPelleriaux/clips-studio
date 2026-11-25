# Audit SEO — Clips Studio (http://localhost:3000)

Date : 25 novembre 2026 · Périmètre : 15 URL (14 routes + 1 test 404), serveur `next dev` et build statique `out/` du 25/11 08:28.

> **Contexte essentiel.** Le site est volontairement fermé aux moteurs (`public/robots.txt` : `Disallow: /`, `public/_headers` : `X-Robots-Tag: noindex, nofollow`). Cet audit mesure donc la **préparation au lancement**, pas un problème d'indexation actuel. Ne rien ouvrir avant d'avoir corrigé les points « Critique » ci-dessous.

## Résumé

**Score SEO : 42 / 100** (préparation au lancement)
**Type détecté :** SaaS / outil web (édition vidéo dans le navigateur, offres Gratuit / Pro / Ultra), en français, interface bilingue FR/EN.

| Catégorie | Poids | Score |
|---|---|---|
| SEO technique | 22 % | 45 |
| Qualité du contenu | 23 % | 55 |
| SEO on-page | 20 % | 40 |
| Données structurées | 10 % | 5 |
| Performance (CWV) | 10 % | 60 |
| Préparation recherche IA | 10 % | 30 |
| Images | 5 % | 40 |

### 5 problèmes majeurs
1. **La langue change côté navigateur, pas dans l'URL.** Le script de démarrage (`src/lib/preferences.ts:312`) bascule en anglais tout visiteur dont le navigateur n'est pas en français. Googlebot fait généralement son rendu avec une langue `en-US` : il verra un HTML servi en français (`lang="fr"`) puis réécrit en anglais. Signaux contradictoires, et la version anglaise n'a aucune URL à indexer.
2. **L'accueil ne mène nulle part.** Le seul lien `<a href>` de l'accueil (et de presque toutes les pages) est `/`. `/aide`, `/offres`, `/transparence` ne sont atteignables que depuis Paramètres ou des liens contextuels. Un robot qui part de `/` ne trouve rien d'autre.
3. **Aucun sitemap** (`/sitemap.xml` → 404) et pas de `metadataBase` ni d'URL canonique.
4. **Les pages d'application sont indexables.** `/clips`, `/studio`, `/resultats`, `/parametres`, `/performances`, `/profil`, `/connexion`, `/diagnostic` sont des écrans vides sans session (7 à 60 mots). Seul `/admin` porte `noindex`.
5. **Titres de page sans la marque, une seule description.** `/aide` s'intitule « Aide », `/offres` « Offres », etc. Toutes les pages réutilisent la même meta description. Pas d'Open Graph, pas d'image de partage, pas de favicon (`/favicon.ico` → 404).

### 5 gains rapides
1. Gabarit de titre dans `src/app/layout.tsx` : `title: { default: …, template: "%s — Clips Studio" }`. Une ligne.
2. `robots: { index: false }` dans les `metadata` des 8 pages d'application.
3. `src/app/sitemap.ts` listant `/`, `/aide`, `/offres`, `/transparence`, `/programme-createur/conditions` (compatible `output: "export"`).
4. Liens visibles dans le pied de page ou la barre latérale : Aide, Offres, Transparence.
5. `metadataBase`, `openGraph` et `src/app/icon.png` + `opengraph-image.png` (conventions de fichiers Next.js, sans code).

---

## SEO technique — 45

**Ce qui marche**
- Site statique (`output: "export"`) : HTML complet sans exécuter de JavaScript. Le H1 et le texte de l'accueil sont dans le HTML brut.
- En-têtes de sécurité solides dans `public/_headers` : HSTS, `nosniff`, `X-Frame-Options: DENY`, `frame-ancestors 'none'`, Permissions-Policy, CSP en mode Report-Only.
- Cache immuable sur `/_next/static/*`.
- La 404 renvoie bien le code 404 avec `noindex`.

**Problèmes**
| Gravité | Constat | Correction |
|---|---|---|
| Critique (au lancement) | `robots.txt` `Disallow: /` + `X-Robots-Tag: noindex, nofollow` | Retirer les deux ensemble le jour J (les commentaires des fichiers le rappellent déjà). Garder `Disallow` sur `/admin` si besoin. |
| Haute | Langue choisie en JS d'après `navigator.language` (voir résumé) | Publier les pages publiques sous des URL par langue (`/` en FR, `/en/…` en EN) avec `hreflang`, **ou** ne pas appliquer la détection automatique aux pages publiques (accueil, aide, offres, transparence). |
| Haute | Pas de sitemap | `src/app/sitemap.ts` (5 URL publiques). |
| Haute | Pages d'application indexables | `robots: { index: false }` sur `(app)/*`, `parametres`, `performances`, `profil`, `connexion`, `diagnostic`. |
| Moyenne | Pas de `metadataBase` ni de canonique | `metadataBase: new URL("https://<domaine>")` et `alternates: { canonical: "/" }` par page publique. |
| Basse | La 404 porte le titre de l'accueil | `src/app/not-found.tsx` avec `metadata.title = "Page introuvable"`. |
| Basse | HSTS sans `includeSubDomains` | À ajouter une fois tous les sous-domaines en HTTPS. |

## Qualité du contenu — 55

**Ce qui marche**
- `/aide` (≈4 900 mots) et `/transparence` (≈3 100 mots) sont riches, bien structurés (H1 → H2 → H3 cohérents) et très utiles. La page Transparence (rôle exact de l'IA, données collectées, durée de conservation) est un vrai signal de confiance (E-E-A-T).
- `/offres` a un tableau comparatif détaillé.

**Problèmes**
| Gravité | Constat | Correction |
|---|---|---|
| Haute | Accueil très mince : ≈54 mots, un H1, un champ et deux boutons. Rien ne répond à « qu'est-ce que c'est, pour qui, combien, pourquoi vous ». | Ajouter sous le compositeur une section courte : 3 bénéfices, plateformes visées (TikTok, Reels, Shorts), « votre vidéo reste sur votre ordinateur » développé, lien vers Offres et Aide, 3-5 questions fréquentes. Viser 300-500 mots sans gêner l'outil. |
| Moyenne | Aucune page « À propos », mentions légales ou contact | Mentions légales (obligatoires en France pour un site commercial) et une page de contact : signaux de confiance pour les moteurs et les utilisateurs. |
| Basse | Nom provisoire (`src/config/product.ts`) | Choisir le nom définitif avant le lancement : changer de marque après indexation coûte cher. |

## SEO on-page — 40

| URL | Titre | H1 | Mots |
|---|---|---|---|
| `/` | Clips Studio — vos longues vidéos en clips courts | Une vidéo longue. Des clips prêts à publier. | 54 |
| `/aide` | **Aide** | Aide | 4 901 |
| `/offres` | **Offres** | Offres | 333 |
| `/transparence` | **Transparence** | Transparence | 3 156 |
| `/programme-createur/conditions` | Conditions du programme créateur | idem | 1 060 |
| `/clips` | (titre de l'accueil) | aucun | 24 |
| `/studio`, `/connexion`, `/performances`, `/profil` | — | aucun | 7-15 |

**Problèmes**
- **Haute** — Titres sans marque ni mot-clé (« Aide », « Offres »). Avec le gabarit, « Offres » devient « Offres — Clips Studio » ; mieux : « Tarifs et offres — Clips Studio ».
- **Haute** — Une seule meta description pour tout le site. En écrire une par page publique (aide, offres, transparence).
- **Haute** — Maillage interne quasi nul (voir résumé). Ajouter un pied de page avec liens.
- **Moyenne** — Pas d'Open Graph ni de Twitter Card : un lien partagé s'affiche sans image ni description propre.
- **Basse** — H1 « Aide » / « Offres » très génériques ; « Aide de Clips Studio », « Offres et tarifs ».

## Données structurées — 5

Aucun JSON-LD sur le site.

À ajouter :
- **Accueil** : `SoftwareApplication` (ou `WebApplication`) avec `applicationCategory: "MultimediaApplication"`, `operatingSystem: "Web"`, `offers` (Gratuit / Pro / Ultra), plus `Organization` (nom, logo, URL).
- **Offres** : les `offers` ci-dessus avec prix et devise.
- **Aide** : `FAQPage` n'apporte plus de résultat enrichi sur Google pour ce type de site, mais reste lu par les moteurs IA. Optionnel.

## Performance — 60

Mesures en `next dev` (non représentatives) : TTFB 385 ms, LCP ≈1,0 s (le H1, du texte), CLS 0.
Build de production (`out/`) :
- **20 scripts sur l'accueil, ≈1,37 Mo non compressés, ≈430 Ko gzip.** Lourd pour une page d'accueil dont le rôle est d'expliquer et de convertir. Un fichier de 1,5 Mo existe dans les chunks (probablement MediaPipe/mediabunny) — vérifier qu'il n'est chargé qu'à l'import d'une vidéo.
- CSS : ≈16 Ko gzip. Bien.
- Polices : seule Plus Jakarta Sans est préchargée ; les 8 autres ont `preload: false`. Bien.
- Pas de données terrain (CrUX) : site non public. À mesurer avec PageSpeed Insights après le lancement ; l'INP est à surveiller vu la quantité de JS.

## Images — 40

- Aucune `<img>` sur l'accueil (logo et visuels en SVG/CSS) : rien à corriger côté `alt`.
- **Pas de favicon** ni d'icône Apple, pas de manifeste web.
- **Pas d'image Open Graph** (1200×630) pour les partages sociaux.

## Préparation recherche IA et agents — 30

- Les robots IA (GPTBot, ClaudeBot, PerplexityBot, Google-Extended) sont bloqués comme les autres par `Disallow: /`. Au lancement, décider explicitement de leur accès dans `robots.txt`.
- Pas de `/llms.txt` (optionnel ; ignoré par Google, lu par certains outils IA).
- Bon point : `/aide` et `/transparence` sont découpés en sections courtes, titrées, factuelles — facilement citables.
- Pour les agents : les boutons de navigation ont des libellés accessibles (« Nouveau projet », « Se connecter », « Menu du compte »). Mais la navigation passe par des boutons et non des liens : un agent ne découvre pas les pages.

## Limites de cet audit
- Les scripts Python du plugin claude-seo n'ont pas pu tourner (Python 3.11+ absent) : audit fait à la main avec curl, le navigateur intégré et le code source. Pas de PDF généré.
- Pas de données Google (Search Console, CrUX, GA4) ni de backlinks : site non public.
- Mesures de performance en mode développement, sauf poids des fichiers (build `out/`).
- Pas de captures d'écran enregistrées ; rendu mobile vérifié à l'œil (375×812, correct).
