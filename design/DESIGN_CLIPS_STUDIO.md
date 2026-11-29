# Clips Studio — Direction artistique
> Une salle de montage chaude, tenue comme une page imprimée — l'orange comme seul signal.

**Thèmes :** sombre « Salle de montage » (défaut) · clair « Papier »

Clips Studio prend son caractère au logiciel de montage : fond graphite légèrement chaud, timeline colorée, orange de marque qui dit « c'est ici qu'on agit ». De Claude, il prend la retenue : une seule couleur vive, des gris chauds plutôt que froids, de l'encre plutôt que du noir, des surfaces plates séparées par des traits fins, de l'air autour des titres. Le résultat doit ressembler à un outil de création sérieux, pas à une appli de réseau social.

| Vient de Clips Studio | Vient de Claude |
|---|---|
| Sombre par défaut, graphite chaud | Thème clair en papier chaud (parchemin → papier → pierre) |
| Orange de marque pour l'action principale | Un seul accent, utilisé avec parcimonie |
| Bricolage Grotesque pour les titres | Hiérarchie par la taille plus que par la graisse |
| Boutons pilule, timeline colorée | Surfaces plates, traits fins, ombres presque absentes |
| Sous-titres vidéo en polices fortes | Accent éditorial en serif sur les pages vitrines |

## Couleurs

### Salle de montage (sombre)

| Jeton | Valeur | Rôle |
|---|---|---|
| `canvas` | `#151317` | Fond de page |
| `surface` | `#1c191f` | Panneaux, cartes |
| `raised` | `#26222a` | Champs, éléments posés sur un panneau |
| `band` | `#0d0c0e` | Bande de rupture : pied de page, fond d'aperçu vidéo |
| `fg` | `#f4f2ef` | Texte principal, blanc chaud |
| `muted` | `#aba6b0` | Texte secondaire |
| `subtle` | `#938d99` | Légendes, indications |
| `line` / `line-strong` | blanc chaud 8 % / 15 % | Traits fins / contrôles et survol |
| `accent` | `#ff5a36` | Orange de marque |
| `on-accent` | `#1a0c06` | Texte sur l'orange |

### Papier (clair)

| Jeton | Valeur | Rôle |
|---|---|---|
| `canvas` | `#f8f8f6` | Parchemin, fond de page |
| `surface` | `#ffffff` | Papier, cartes |
| `raised` | `#efeeeb` | Pierre, champs et surfaces imbriquées |
| `band` | `#121212` | Bande de rupture |
| `fg` | `#121212` | Encre — jamais `#000` |
| `muted` | `#5c5a54` | Texte secondaire, gris chaud |
| `subtle` | `#69675f` | Légendes |
| `line` / `line-strong` | encre 9 % / 18 % | Traits |
| `accent` | `#c93512` | Orange profond (l'orange vif n'atteint pas 4,5:1 sur papier) |
| `on-accent` | `#ffffff` | Texte sur l'orange |

### États et timeline

| Jeton | Sombre | Clair | Rôle |
|---|---|---|---|
| `success` | `#4ade80` | `#15803d` | Réussite |
| `warning` | `#fbbf24` | `#b45309` | Attention |
| `danger` | `#f87171` | `#dc2626` | Erreur, suppression |
| `track-video` | `#5a2a1f` | `#e9d3cc` | Plans — braise |
| `track-text` | `#b0431f` | `#c93512` | Accroche — orange |
| `track-caption` | `#6e5426` | `#e6dcc6` | Sous-titres — ocre |
| `track-broll` | `#4a3a52` | `#ddd3e3` | B-Roll — prune |

Les états ne servent qu'à signaler un état (icône, texte court, fond teinté à 10 %), jamais à décorer. La timeline est le seul endroit où plusieurs teintes cohabitent : elles restent dans la famille chaude (braise, ocre, prune) pour ne pas casser le monochrome.

### Contrastes (WCAG AA vérifiés)

| Paire | Rapport |
|---|---|
| `fg` sur `canvas` — sombre / clair | 16,5 / 17,6 |
| `muted` sur `surface` — sombre / sur `raised` — clair | 7,3 / 5,9 |
| `subtle` sur `raised` — sombre / clair | 4,8 / 4,9 |
| `accent` sur `canvas` — sombre / clair | 6,0 / 4,9 |
| `on-accent` sur `accent` — sombre / clair | 6,2 / 5,3 |

Le mode « contraste renforcé » relève `muted`, `subtle` et les traits (voir `VARIABLES_CLIPS_STUDIO.css`).

## Typographie

| Famille | Rôle | Graisses |
|---|---|---|
| **Plus Jakarta Sans** | Toute l'interface | 400, 500, 600 |
| **Bricolage Grotesque** | Titres, logo | 600, 700 ; 800 pour le logo seul |
| **Source Serif 4** *(italique)* | Accent éditorial, pages vitrines | 400 |
| **TikTok Sans** + polices de marque | Sous-titres et accroche sur la vidéo | selon le style choisi |

La serif est l'emprunt le plus visible à Claude : un mot ou une fin de ligne en italique dans un titre vitrine (« Vos meilleurs moments, *prêts à poster* »). Jamais dans le studio, jamais pour une phrase entière.

Les polices de sous-titres (TikTok Sans, Anton, Bebas Neue, Montserrat 800…) appartiennent à la vidéo, pas à l'interface : elles ne servent jamais à un titre de page.

### Échelle

| Rôle | Famille | Taille | Graisse | Interligne | Approche |
|---|---|---|---|---|---|
| `micro` | Sans | 11px | 500 | 1,45 | +0,01em |
| `caption` | Sans | 12px | 400 | 1,4 | — |
| `ui` | Sans | 13px | 500 | 1,45 | — |
| `body` | Sans | 14px | 400 | 1,5 | — |
| `lead` | Sans | 16px | 400 | 1,6 | — |
| `heading-sm` | Display | 20px | 600 | 1,3 | −0,01em |
| `heading` | Display | 24px | 600 | 1,25 | −0,015em |
| `title` | Display | 30px | 700 | 1,2 | −0,02em |
| `hero` | Display | 44px | 700 | 1,1 | −0,025em |

13px est la taille de travail du studio (densité d'un logiciel de montage). Les pages de lecture montent à 14-16px.

Règle de retenue : la hiérarchie se fait d'abord par la taille et la couleur (`fg` → `muted` → `subtle`), ensuite par la graisse. Pas de `font-bold` sur du texte courant ; 600 suffit pour un libellé de bouton ou un titre de carte.

## Espacement et formes

**Unité :** 4px, rythme courant de 8px.

| Pas | 4 | 8 | 12 | 16 | 24 | 32 | 40 | 64 | 80 |
|---|---|---|---|---|---|---|---|---|---|

- Entre éléments d'un composant : 8-12px
- Intérieur d'une carte : 16px (studio) à 24-32px (vitrine)
- Entre sections d'une page vitrine : 64-80px
- Largeur de page : 1200px ; colonne de lecture : 680px

### Rayons

| Jeton | Valeur | Usage |
|---|---|---|
| `control` | 8px | Boutons icône, onglets, éléments de menu |
| `field` | 12px | Champs, miniatures, clips de timeline |
| `card` | 16px | Cartes, menus déroulants |
| `panel` | 24px | Cadre de saisie, fenêtres, cartes d'offre |
| `pill` | 999px | Boutons texte, pastilles, curseurs |

Plus un élément est grand, plus son rayon l'est. Un élément imbriqué a un rayon plus petit que son parent.

### Élévation

| Jeton | Usage |
|---|---|
| aucune | Par défaut : cartes et panneaux sont plats, séparés par `line` |
| `shadow-soft` | Survol d'une carte, offre mise en avant |
| `shadow-pop` | Ce qui flotte : menus, fenêtres, tiroirs |

## Composants

### Bouton principal
Pilule, fond `accent`, texte `on-accent`, 600, hauteur 36px (`md`) ou 44px (`lg`). **Un seul par zone** : Analyser, Exporter, Ajouter. C'est la seule surface orange pleine de l'écran.

### Bouton inverse
Pilule, fond `fg`, texte `canvas`. Pour passer à l'étape suivante (Télécharger, Continuer). C'est le « bouton encre » de Claude.

### Bouton secondaire
Pilule, trait `line-strong`, fond `raised` à 40 %, texte `fg`. Survol : fond `raised`.

### Bouton discret
Sans fond ni trait, texte `muted` ; survol : fond `raised`, texte `fg`.

### Bouton icône
Carré 28 ou 36px, rayon `control`, icône `muted` ; survol : fond `raised`.

### Champ
Fond `raised`, trait `line`, rayon `field`, texte 14px. Focus : contour 2px `accent` décalé de 2px. Pas de changement de fond au focus.

### Cadre de saisie (accueil)
Fond `surface`, trait `line`, rayon `panel`, intérieur 16px. Le tiroir d'options sort de dessous, même rayon.

### Carte de clip
Miniature 9:16 au rayon `field`, titre en `ui` 600, durée et score en `micro` `subtle`. Plate ; `shadow-soft` au survol.

### Carte d'offre
Fond `surface` sur `canvas`, rayon `panel`, intérieur 32px. Nom de l'offre en `heading`, prix en `title`. L'offre mise en avant reçoit `shadow-soft` et un trait `accent` — pas un fond orange.

### Timeline
Fond `band` pour la zone vidéo, pistes aux couleurs `track-*`, clips au rayon `field`, minutages en `micro`. Tête de lecture : trait 2px `accent`.

### Fenêtre
Fond `surface`, rayon `panel`, `shadow-pop`, titre `heading-sm`. Entrée : `pop-in` 180ms ; sortie 140ms.

### Badge
Pilule, `micro`, fond teinté à 10 % de la couleur d'état ou `raised`, texte de la couleur d'état ou `muted`.

### Lien dans le texte
Couleur `fg`, souligné fin ; survol : soulignement `accent`. Le lien reste de la typographie, pas une tache de couleur.

### Pied de page
Bande `band`, liens `subtle` 13px, colonnes groupées. La seule vraie rupture de ton de la page.

## Orange : où, et où jamais

**Oui** — bouton principal (un par zone), point final du logo, contour de focus, tête de lecture, curseur actif, piste d'accroche, mot-clé surligné dans la transcription, offre mise en avant (trait).

**Non** — fonds de section, grands aplats, texte courant, liens, icônes décoratives en série, dégradés.

## Faire

- Garder le sombre comme thème du studio : la vidéo se juge mieux sur fond sombre.
- Utiliser le thème Papier pour les pages de lecture (offres, transparence, profil, aide) si elles passent en clair.
- Employer les jetons (`bg-surface`, `text-muted`…) ; jamais de couleur écrite en dur.
- Laisser respirer les titres : 64-80px entre sections vitrines, 24px au-dessus d'un titre de panneau.
- Séparer par des traits fins (`line`) avant d'ajouter une ombre.
- Préférer le gris chaud au gris neutre quand une nouvelle teinte est nécessaire.

## Ne pas faire

- Deux boutons orange côte à côte.
- Une deuxième couleur de marque (bleu, violet, vert) pour « varier ».
- Du noir pur pour le texte en thème clair, du blanc pur en thème sombre.
- Une graisse 800 ailleurs que dans le logo et les sous-titres vidéo.
- La serif dans le studio, ou sur une phrase entière.
- Des dégradés, des lueurs, du verre dépoli.
- Des ombres sur des cartes au repos.
- Des lignes d'aide sous les réglages : l'interface se comprend sans texte explicatif.

## Mouvement

| Action | Durée | Courbe |
|---|---|---|
| Survol, appui, couleur | 150ms | `ease-out-soft` |
| Entrée d'un menu, d'une fenêtre, d'une page | 180-240ms | `ease-out-soft` |
| Sortie | 140ms | `ease-in-soft` |

Appui sur un bouton : `scale(0.97)`. Tout s'arrête si l'appareil demande moins d'animations (ou si « Animations : réduites » est choisi), sauf l'indicateur de chargement, ralenti.

## Images et icônes

Icônes au trait, monochromes (`fg` ou `muted`), épaisseur constante — jamais multicolores. Les images sont des extraits vidéo réels, au rayon `field` ou `card`, sans cadre décoratif. Pas de rendu 3D ni d'illustration de mascotte.

## Fichiers

| Fichier | Contenu |
|---|---|
| `VARIABLES_CLIPS_STUDIO.css` | Variables CSS par thème, sans dépendance |
| `THEME_CLIPS_STUDIO.css` | Bloc `@theme` Tailwind v4 qui expose les variables en classes |
| `TOKENS_CLIPS_STUDIO.json` | Jetons au format W3C Design Tokens |
| `DESIGN_CLIPS_STUDIO.md` | Ce document |

Les noms de jetons de couleur sont ceux de `src/app/globals.css`. Nouveaux par rapport au code actuel : `band`, `shadow-soft`, les rayons nommés, l'échelle `text-*` et la police `editorial`.
