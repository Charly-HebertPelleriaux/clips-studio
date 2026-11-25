# Plan d'action SEO — Clips Studio

Tout ceci se fait **avant** de retirer le blocage des moteurs. Ordre : Critique > Haute > Moyenne > Basse.

## Critique (avant le lancement)
- [ ] **Langue par URL.** Pages publiques en FR à `/`, en EN à `/en/…`, avec `hreflang` ; ou pas de bascule automatique de langue sur les pages publiques. Aujourd'hui Googlebot risque de voir la page réécrite en anglais (`src/lib/preferences.ts:312`).
- [ ] **Ouvrir le site le jour J** : retirer `Disallow: /` de `public/robots.txt` et `X-Robots-Tag` de `public/_headers`, ensemble. Ajouter `Sitemap: https://<domaine>/sitemap.xml`.

## Haute (semaine 1)
- [ ] Gabarit de titre : `title: { default: "Clips Studio — vos longues vidéos en clips courts", template: "%s — Clips Studio" }` dans `src/app/layout.tsx`.
- [ ] `robots: { index: false }` sur `/clips`, `/studio`, `/resultats`, `/parametres`, `/performances`, `/profil`, `/connexion`, `/diagnostic`.
- [ ] `src/app/sitemap.ts` : `/`, `/aide`, `/offres`, `/transparence`, `/programme-createur/conditions`.
- [ ] Pied de page (ou barre latérale) avec de vrais liens `<Link>` vers Aide, Offres, Transparence.
- [ ] Meta description propre à `/aide`, `/offres`, `/transparence`.
- [ ] Contenu d'accueil sous le compositeur : bénéfices, plateformes, confidentialité, liens, FAQ courte (300-500 mots).

## Moyenne (mois 1)
- [ ] `metadataBase` + `alternates.canonical` par page publique.
- [ ] `openGraph` + `twitter` dans le layout ; `src/app/opengraph-image.png` (1200×630).
- [ ] `src/app/icon.png` + `apple-icon.png` (favicon aujourd'hui en 404).
- [ ] JSON-LD `SoftwareApplication` + `Organization` sur l'accueil, `offers` sur `/offres`.
- [ ] Mentions légales et page de contact.
- [ ] Vérifier que le chunk de 1,5 Mo n'est pas chargé par l'accueil ; viser < 200 Ko gzip de JS sur `/`.

## Basse (backlog)
- [ ] `src/app/not-found.tsx` avec un titre « Page introuvable ».
- [ ] Titres plus descriptifs : « Tarifs et offres », « Aide de Clips Studio ».
- [ ] Choix explicite des robots IA dans `robots.txt` ; `/llms.txt` optionnel.
- [ ] HSTS `includeSubDomains` quand tous les sous-domaines sont en HTTPS.
- [ ] Nom définitif du produit avant indexation.

## Après le lancement (continu)
- [ ] Search Console : soumettre le sitemap, suivre les pages exclues.
- [ ] PageSpeed Insights / CrUX : LCP, INP, CLS réels sur mobile.
