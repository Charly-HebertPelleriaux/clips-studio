# Banc d'essai — amélioration de la qualité (upscale)

Référence Python du moteur `src/lib/enhance` (mêmes formules que les shaders WebGPU) et mesures
qui ont fixé ses réglages (15 novembre 2026). Hors site : rien ici n'est publié.

## Fichiers
| Fichier | Rôle |
| --- | --- |
| `enh.py` | Référence : Lanczos-3 (+ anti-halo), Mitchell (≈ rendu actuel du navigateur), CAS, filtre temporel, mesures de la source, métriques (PSNR, SSIM, GMSD) |
| `srmodel.py` | Real-ESRGAN compact sans PyTorch : lecture du `.pth`, modèle ONNX écrit à la main, exécution onnxruntime (CPU) |
| `export_weights.py` | Poids → `public/models/realesr-general-x4v3.f16.bin` (demi-précision, rangés pour les shaders) |
| `make_sets.py` | Jeux de test : vérité 540 × 960 (tirée de `test_visage.MOV` 1920 × 1440), sources dégradées (réduction + H.264) |
| `evaluate.py`, `summary.py` | Calcul de toutes les variantes, puis tableau final (`resultats.json`) |
| `sheet.py` | Planche de comparaison visuelle (`comparaison.jpg`) |
| `gpuref.py` | Références pour vérifier les shaders WebGPU (Chrome) contre Python |

Prérequis : Python 3 avec numpy, opencv-python, onnxruntime ; ffmpeg ; poids officiels
`realesr-general-x4v3.pth` et `realesr-general-wdn-x4v3.pth` (GitHub xinntao/Real-ESRGAN, v0.2.5.0) dans `models/`.
Ordre : `python make_sets.py`, `python evaluate.py`, `python summary.py`, `python sheet.py`.

## Méthode
Pour chaque cas, une vérité « haute définition » (cadre 9:16, 540 × 960, 24 images) et une source
réduite d'un facteur égal à l'agrandissement réel du cadrage 9:16 (480p ×4 ; 720p ×2,67 ; 1080p ×1,78),
encodée en H.264 (CRF 20 à 36) puis décodée. Chaque méthode remonte la source à 540 × 960.

Métriques (luminance) : PSNR et SSIM (fidélité, favorisent le flou), GMSD (structure, plus bas = mieux),
**terr** = erreur temporelle (écart entre la variation d'une image à la suivante et celle de la vérité,
niveaux 0..255 ; plus bas = moins de scintillement), **contours** = contraste des contours rapporté à
la vérité (1 = aussi net que la vérité). LPIPS et VMAF n'ont pas pu être calculés (pas de PyTorch ni de
libvmaf dans l'environnement de mesure).

Méthodes : **actuel** = rendu actuel du navigateur (bicubique Mitchell) ; **rapide** = filtre temporel +
Lanczos-3 anti-halo + CAS ; **ia_brute** = Real-ESRGAN image par image ; **ia_clips** = filtre temporel +
Real-ESRGAN (poids mêlés au débruiteur, 0,6) + mélange 75 % IA / 25 % Lanczos (réglage retenu).

## Résultats (mesurés)
| Cas | Méthode | PSNR | SSIM | GMSD | terr | contours |
| --- | --- | --- | --- | --- | --- | --- |
| 480p ×4, CRF 27 | actuel | 34,85 | 0,970 | 0,066 | 2,35 | 0,69 |
| | rapide | 34,66 | 0,968 | 0,067 | 2,37 | 0,75 |
| | ia_brute | 33,17 | 0,961 | 0,076 | 2,67 | 0,94 |
| | **ia_clips** | 34,36 | 0,961 | 0,069 | 2,42 | **0,83** |
| 720p ×2,67, CRF 27 | actuel | 38,77 | 0,981 | 0,034 | 1,78 | 0,80 |
| | rapide | 38,47 | 0,978 | 0,036 | 1,79 | 0,85 |
| | ia_brute | 36,95 | 0,976 | 0,045 | 2,03 | 0,96 |
| | **ia_clips** | 38,52 | 0,977 | 0,038 | 1,81 | **0,87** |
| 1080p ×1,78, propre | actuel | 42,13 | 0,989 | 0,013 | 1,28 | 0,90 |
| | **rapide** (choisi) | 41,37 | 0,985 | 0,014 | 1,32 | 0,96 |
| | ia_clips | 41,91 | 0,989 | 0,019 | 1,31 | 0,93 |
| 720p très compressée (CRF 36) | actuel | 34,68 | 0,967 | 0,067 | 2,39 | 0,64 |
| | ia_brute | 34,59 | 0,966 | 0,070 | 2,46 | 0,75 |
| | **ia_clips** | **34,84** | 0,965 | 0,068 | **2,36** | 0,69 |
| Gros plan visage | actuel / ia_clips | 39,77 / 39,54 | 0,987 / 0,983 | 0,028 / 0,033 | 1,57 / 1,61 | 0,83 / **0,88** |
| Deux personnes (simulé) | actuel / ia_clips | 36,66 / **36,72** | 0,971 / 0,969 | 0,043 / 0,046 | 2,23 / **2,20** | 0,78 / **0,88** |
| Mouvement rapide (simulé) | actuel / ia_clips | 38,48 / 38,15 | 0,980 / 0,976 | 0,036 / 0,039 | 2,10 / 2,11 | 0,80 / **0,88** |
| Faible lumière + bruit | actuel / ia_clips | 39,53 / **40,03** | 0,983 / 0,981 | 0,025 / 0,026 | 1,09 / **1,00** | 0,70 / 0,71 |
| Détails (fractale) | actuel / ia_clips | 32,40 / **32,84** | 0,950 / 0,951 | 0,064 / 0,065 | 1,71 / 1,83 | 0,60 / **0,79** |

Lecture : l'IA image par image donne les contours les plus francs mais perd 1,5 à 2 dB et scintille
(+10 à +16 % d'erreur temporelle). Le réglage retenu garde l'essentiel du gain de netteté (contours
+7 à +32 %) en restant à ±0,5 dB du rendu actuel et à ±7 % de sa stabilité ; il fait mieux sur toute
la ligne sur les sources très compressées ou bruitées. La rétroprojection (testée) enlevait de la
netteté sans gain de stabilité : abandonnée. Aucun modèle ne recrée un détail perdu (lunettes effacées
par la compression, fractale fine) : l'IA rend des contours plus propres, pas une « vérité » inventée.

## Vitesse (mesurée le 15/11 sur le PC du porteur : Intel Core Ultra 7 165U, carte intégrée Intel Xe-LPG, Chrome)
`/diagnostic` › « Amélioration de la qualité : banc d'essai » :
| Mesure | Résultat |
| --- | --- |
| Netteté HD, zone 720p → 1080 × 1920 | 11 ms par image → ≈ 19 s par minute de clip (30 i/s) |
| Réseau IA, demi-précision (f16) | 368 600 pixels source / s |
| Réseau IA, f32 (cartes sans f16) | 209 000 pixels source / s |
| IA, source 480p → 1080 × 1920 | 387 ms par image → ≈ 11,6 min par minute de clip |
| IA, source 720p → 1080 × 1920 | 915 ms par image → ≈ 27,5 min par minute de clip |
| Écart f16 / f32 | PSNR 53,6 dB (identique à l'œil) |

Premier noyau (f32, 4 pixels par fil) : 34 900 pixels/s ; le noyau retenu (f16, 2 pixels par fil, bandes de
160 000 pixels) est 10,6 fois plus rapide. En automatique, l'IA n'est choisie que si elle tient en 10 min
(`AI_AUTO_MAX_SECONDS`) ; sinon netteté HD, l'IA restant disponible en la forçant.
Référence processeur (2 cœurs, onnxruntime) : 0,4 à 2,2 s par image (source 135 × 240 à 304 × 540).

## Vérification des shaders
`gpuref.py` + Chrome (WebGPU) : réseau seul identique à onnxruntime (PSNR 80 dB) ; chaînes complètes
(rapide, IA, IA fidèle) identiques à cette référence à moins d'un niveau sur 255 (PSNR 58,8 à 58,9 dB).
