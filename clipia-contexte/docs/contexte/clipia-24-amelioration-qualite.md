# Clips Studio (ClipIA) — Amélioration de la qualité (upscale)

Écrit le 15 novembre 2026 (enregistré dans Git). Complète `clipia-20-studio-montage-export.md`.
Droits par offre et service du modèle : `clipia-30-offres-et-couts.md`.

## Constat de départ
Un clip 9:16 est presque toujours agrandi : source 1080p recadrée ×1,78, 720p ×2,67, 480p ×4. Avant, le navigateur agrandissait au dessin (bicubique Mitchell, `imageSmoothingQuality = "high"`).

## Choix technique
- **Dans le navigateur, sur la carte graphique de l'utilisateur (WebGPU)** : 0 € par minute, la vidéo ne quitte pas l'ordinateur, aucune dépendance npm ajoutée (shaders WGSL écrits à la main).
- Écartés : serveur GPU (≈ 0,01 à 0,03 $/min de calcul mais stockage, envoi de la vidéo, carte bancaire et sécurité multi-utilisateur) ; prestataires (fal.ai ≈ 0,0005 à 0,001 $/mégapixel, ByteDance ≈ 0,0072 $/s en 1080p ; Topaz API sur devis) : à valider par le porteur s'il faut un jour plus rapide ; Video2X (AGPL-3.0) ; RealBasicVSR/BasicVSR++ (lourds, PyTorch, poids sous licences de recherche).
- **IA retenue : Real-ESRGAN compact `realesr-general-x4v3` (BSD-3, usage commercial permis)**, mêlé à sa variante débruiteuse (`wdn`, 0,6 ; 0,4 si bruit). Poids f16 dans `public/models/realesr-general-x4v3.f16.bin` (4,9 Mo, licence à côté). Depuis le 15/11 (offres), ce fichier **n'est plus publié avec le site** (`nettoyer-build.mjs` le retire de `out/`) : il est servi par Supabase Storage, dossier privé `modeles`, aux seuls comptes Pro, Ultra et développeur. Sans lui : netteté HD.
- **Netteté HD (sans IA)** : Lanczos-3 + bride anti-halo + netteté adaptative AMD CAS (MIT).
- **Stabilité temporelle** : filtre temporel adapté au mouvement sur l'image source (zones immobiles moyennées, mouvement intact, suit le cadrage qui bouge), puis IA mêlée à 75 % avec le Lanczos (fidélité). Rétroprojection testée puis abandonnée (enlevait de la netteté).

## Où ça s'insère
- Dans l'**export** (`lib/video/export-clip.ts`) : chaque zone de la source agrandie par la composition passe par la carte graphique **avant** l'accroche et les sous-titres (dessinés après, toujours nets), dans le même encodage. Coupes, silences, son, cadrage, 9:16 inchangés.
- `lib/enhance/` : `analyze.ts` (mesures + décision, pur), `frame.ts` (zones agrandies, dessin en 2 temps), `gpu.ts` + `shaders.ts` (moteur), `session.ts` (carte, analyse de la source, vitesse mesurée), `compare.ts` (avant/après), `weights.ts`, `half.ts`, `wgpu.ts` (types WebGPU locaux).
- Interface : onglet **Exportation** du studio, interrupteur **Améliorer la qualité** (désactivé par défaut ; `EnhancePanel.tsx`) : diagnostic (source, agrandissement, traitement choisi, temps estimé), « Réglages » : Automatique / Rapide / IA et **Comparer avant / après** (image du milieu du clip, zoom 100 %). Réglage gardé dans le clip (`Clip.enhance`).
- Décision automatique : rien si agrandissement < ×1,05 ; netteté HD si < ×1,5, ou source propre < ×2,2 ; IA si ≥ ×2,2 ou ≥ ×1,5 sur source compressée (< 0,06 bit/pixel ou blocs), bruitée ou floue ; **IA seulement si elle tient en 10 min sur l'appareil** (sinon netteté HD, IA forçable) ; avertissement si très dégradée.
- Droits : netteté HD pour tous ; IA pour Pro, Ultra et développeur (`aiEnhanceAllowed` dans `lib/offer.ts` + règle `droit_amelioration_ia()` du dossier Storage) — proposition à confirmer.
- Fiabilité : sans WebGPU, ou carte qui lâche pendant l'export → export normal sans amélioration + message ; le clip reste toujours exportable.
- `/diagnostic` › « Amélioration de la qualité : banc d'essai ».

## Mesures réelles (PC du porteur, Intel Xe-LPG, 15/11)
Netteté HD : 9-11 ms/image (≈ 17-19 s par minute de clip). IA (f16) : 368 000 pixels source/s → 0,38 s/image en 480p (≈ 11,5 min par minute de clip), 0,91 s/image en 720p (≈ 27 min). Écart f16/f32 : 53,6 dB. Premier noyau : 10,6 fois plus lent (optimisé le 15/11).

## Qualité (banc `bench/upscale`, 9 cas, vérité HD tirée de `test_visage.MOV`)
Réglage retenu vs rendu d'avant : PSNR à ±0,5 dB, erreur temporelle à ±7 %, contours +7 à +32 % ; meilleur partout sur source très compressée ou bruitée. IA image par image : −1,5 à −2 dB et +10 à +16 % de scintillement. Aucune IA ne recrée un détail effacé. LPIPS/VMAF non mesurés.

## Vérifié / pas vérifié
- Vérifié : shaders = référence Python (58,8 dB ; réseau 80 dB) ; export complet dans Chrome (rapide et IA) : 1080 × 1920, mêmes images, même durée, même son, accroche intacte ; `tests/enhance.test.ts` (16).
- Pas vérifié par Claude : le parcours connecté dans le studio sur une vraie vidéo (`clipia-03-a-faire.md`) ; Safari/Firefox (WebGPU) ; cartes sans f16.

## Pistes
IA limitée aux visages (boîtes MediaPipe) ou aux zones qui bougent (3 à 5 fois moins de calcul) ; WebNN ; traitement en arrière-plan pendant le montage ; serveur GPU payant en option si le porteur le décide.
