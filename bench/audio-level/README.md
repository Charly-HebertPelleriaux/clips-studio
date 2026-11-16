# Banc du volume harmonisé

Compare le son des clips **avec** et **sans** normalisation, mesuré par un outil indépendant
(filtre `ebur128` de ffmpeg : EBU R128 / ITU-R BS.1770), avec la même chaîne que l'export
(`src/lib/audio/level.ts`, `src/lib/audio/limiter.ts`) et un encodage AAC final.

```bash
npx tsx bench/audio-level/compare.ts public/samples/test-parole.mp4.mp4@20 public/samples/test-live.mp4@300
# fichier@début[:durée]  (40 s par défaut) ; ECOUTE=dossier pour garder chaque clip avant / après
```

Résultats : `resultats.json` (détail) et `resultats.txt` (une ligne par clip).

## Comparaison du 16 novembre 2026 (choix du réglage par défaut)

20 passages des vidéos de test (live de 28 min, parole, voix enregistrées, téléphone, ambiance
sans parole, deux enregistrements presque muets), 40 s chacun.

| Mesure (18 clips avec du son) | Sans | Avec |
| --- | --- | --- |
| Sonie, de … à … | -24,1 à -14,8 LUFS | -18,0 à -14,1 LUFS |
| Écart-type entre clips | 2,5 LU | 1,3 LU |
| Écart moyen à -14 LUFS | 5,2 LU | 1,3 LU |
| Clips au-dessus de -1 dBTP (risque de saturation) | 10 | 0 (max -1,2 dBTP après AAC) |
| Plage de sonie (LRA, dynamique) | — | -0,7 LU en moyenne (au plus -1,4) |
| Échantillons au-dessus du plafond / perdus | — | 0 / 0 |

- Mesure du site comparée à ffmpeg : à 0,1 LU près sur tous les clips.
- Clips presque muets (-62 LUFS) : laissés tels quels. Bruit de fond : gain retenu au-delà de -38 LUFS
  de bruit (sans descendre sous -18 LUFS). Voix aux crêtes très fortes : gain retenu (-16,7 LUFS)
  plutôt que d'écraser la voix.
- Limiteur : réduction de plus de 1 dB sur 2,7 % des échantillons en moyenne (5,8 % au plus),
  5,2 dB au maximum.
- Coût (Node, même moteur JavaScript que Chrome) : mesure ≈ 30 ms et traitement ≈ 150 ms pour
  40 s de son stéréo, soit ≈ 1 % d'un export.

**Conclusion : activé par défaut** (`NORMALIZE_DEFAULT`), désactivable dans Paramètres › Montage
et clip par clip dans le studio.
