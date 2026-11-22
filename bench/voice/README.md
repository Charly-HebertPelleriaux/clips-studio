# Banc d'essai « Améliorer la voix » (17 novembre 2026)

Étude des solutions de débruitage de la voix dans le navigateur, et mesures objectives du moteur
retenu (`src/lib/audio/denoise.ts`) face à des débruiteurs existants.

## 1. Solutions étudiées

| Solution | Qualité (littérature + essais) | Calcul | Mémoire / taille | Navigateurs | Licence | Verdict |
| --- | --- | --- | --- | --- | --- | --- |
| **RNNoise** (Xiph, réseau récurrent) en WebAssembly : `@shiguredo/rnnoise-wasm` (SIMD auto), `@jitsi/rnnoise-wasm`, `@sapphi-red/web-noise-suppressor` (AudioWorklet) | Bonne sur les bruits réguliers ; connue pour rogner les consonnes douces et laisser des artefacts dans les bruits forts. Aucun réglage d'intensité (seulement un mélange avec l'original). 48 kHz, tranches de 10 ms. | Très léger (≈ 10 ms de retard en temps réel, un cœur) | Modèle intégré (≈ 100 Ko) ; paquet npm de 2 Mo (plusieurs versions du wasm) | Tous ceux qui ont WebAssembly (SIMD : Chrome 91+, Safari 16.4+) | BSD-3 | Écarté pour l'instant : trop peu de contrôle sur l'agressivité, et **pas mesurable ici** (installation de paquets impossible dans l'espace de travail de Claude). Candidat « mode fort » plus tard. |
| **DeepFilterNet3** (Schröter et al., filtrage profond) en WebAssembly / ONNX : `deepfilternet3-noise-filter`, `deepfilter-standalone` | La meilleure des solutions libres (bruits variables compris). | Facteur temps réel 0,19 sur un cœur d'i5-8250U (article) : ≈ 9 s pour 45 s de clip | Modèle ONNX de 8 à 16 Mo à télécharger, + wasm | Chrome 91+, Firefox 89+, Safari 16.4+ | MIT / Apache-2.0 | Écarté pour l'instant : téléchargement lourd à chaque visite, lent sur téléphone ; à réévaluer si le porteur veut traiter les bruits variables (brouhaha). |
| **GTCRN** (réseau ultra-léger, 48 K paramètres) | Meilleur que RNNoise selon ses auteurs | 33 MMAC/s, très léger | < 1 Mo | via onnxruntime-web | MIT | Écarté : **16 kHz seulement** (tout ce qui est au-dessus de 8 kHz, dont le « s », serait perdu). |
| **Speex** (`preprocess` de speexdsp, WebAssembly) | Classique, réglé pour les appels (assez agressif) | Très léger | ≈ 50 Ko | Tous | BSD | Écarté : même famille que notre moteur, moins de contrôle. |
| `noiseSuppression` du navigateur (getUserMedia) | — | — | — | — | — | **Inutilisable** : seulement pour un micro en direct, pas pour un fichier. |
| FFmpeg `afftdn`, `anlmdn` (ffmpeg.wasm) | Mesurés ci-dessous | Moyen | ffmpeg.wasm ≈ 30 Mo | Tous | LGPL | Écartés : lourds à charger, et moins bons (mesures). |
| **Moteur retenu** : soustraction spectrale douce (OM-LSA de Cohen, gain d'Ephraim-Malah), estimée dans les deux sens du temps, garde-fous anti-agressivité, vent, grondement, clics | Mesurée ci-dessous | **3,6 s de calcul par minute de son mono** ici (2 cœurs lents) ; ≈ 4 s pour 45 s en stéréo | **0 octet de modèle** ; 13 Ko de code (5,6 Ko compressé) ; ≈ 80 Mo de mémoire pendant le calcul d'un clip de 45 s | Tous (JavaScript pur, aucune API récente) | Code du projet | **Retenu** : gratuit, local, réglable, prudent par construction. |

Sources : article DeepFilterNet (arXiv 2305.08227) ; README de `deepfilternet3-noise-filter` (npm) ;
dépôt GTCRN (ICASSP 2024) ; pages npm des paquets RNNoise ; Mozilla Hacks (RNNoise, 2017).

## 2. Banc d'essai

- **Voix** : `public/samples/test-parole.mp4` (vraie voix), 8 extraits de 12 s, dont 4 rendus
  plus aigus (+5 demi-tons, `rubberband`) pour simuler une deuxième voix. Niveau -26 dBFS.
- **Bruits fabriqués** (`make_sets.py`) : ventilation (5, 10, 20 dB), souffle (10, 20), fond
  constant avec ronflement 50 Hz (10, 20), vent par rafales avec claquements (5, 10), petits
  parasites (15), ambiance variable — brouhaha, circulation, vaisselle (5, 10) — et « aucun »
  (la voix seule : rien ne doit être abîmé). 104 cas.
- **Méthodes** : notre moteur (Légère, Normale) ; `afftdn` de FFmpeg 6.1 avec le VRAI niveau de bruit
  de chaque cas (avantage donné à FFmpeg), réduction 12 dB et 24 dB ; `anlmdn` (force 30).
- **Mesures** (`metrics.py`) : STOI (intelligibilité), SI-SDR, baisse du bruit dans les pauses,
  variation de la voix sur les passages propres (moyenne et 5 % des pires tranches = coupures),
  énergie des consonnes sifflantes (4–10 kHz), hauteur de la voix (intonation, en cents),
  rapport de kurtosis (bruit « musical » / métallique), distance log-spectrale.

Relancer : `bash run_ffmpeg.sh`, `npx tsx run_ours.mts` (depuis `bench/voice`), puis
`python3 metrics.py entree,voix-light,voix-normal,afftdn-12,afftdn-24,anlmdn` et `python3 summary.py`.

## 3. Résultats (moyenne des 96 cas avec bruit ; détail par bruit dans `resultats.txt`)

| Méthode | ΔSTOI | Bruit baissé | Voix | Voix, 5 % pires | Consonnes | Consonnes, 5 % pires | Hauteur (cents) | « Métallique » |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Entrée bruitée | 0 | 0 dB | 0 dB | 0 dB | +0,10 dB | 0 dB | 1,1 | 0 |
| **Voix, Légère** | **+0,008** | **7,0 dB** | **-0,15 dB** | **-0,5 dB** | **0,00 dB** | **-0,1 dB** | 1,1 | 0,32 |
| **Voix, Normale** | **+0,008** | **9,2 dB** | **-0,17 dB** | **-0,6 dB** | **0,00 dB** | **-0,1 dB** | 1,1 | 0,37 |
| afftdn 12 dB | -0,002 | 1,4 dB | -0,18 dB | -0,7 dB | -2,8 dB | -4,9 dB | 1,1 | 0,72 |
| afftdn 24 dB | -0,006 | 1,7 dB | -0,19 dB | -0,8 dB | -3,3 dB | -6,5 dB | 1,1 | 1,32 |
| anlmdn | -0,025 | 3,3 dB | -0,61 dB | -3,2 dB | -10,4 dB | -20,0 dB | 1,4 | 1,34 |

Par bruit (Normale) : ventilation -10,5 dB, vent -11,5 dB, parasites -14,3 dB, fond -8,4 dB,
souffle -7,5 dB, ambiance variable -5,2 dB. Voix seule (« aucun ») : voix -0,24 dB, consonnes
intactes, son différent de l'original de -25 dB seulement (le léger bruit de pièce de
l'enregistrement est baissé).

Lecture :
- Le moteur baisse le bruit de 7 à 9 dB en moyenne (jusqu'à 14 dB), sans toucher aux consonnes ni
  à l'intonation, sans coupure (les 5 % de tranches de voix les plus touchées perdent 0,6 dB).
- L'intelligibilité (STOI) monte légèrement ; elle baisse avec toutes les références.
- `afftdn` ne baisse vraiment que le souffle (bruit blanc) ; `anlmdn` efface les consonnes.
- Le « métallique » (kurtosis) reste bas ; ce qui en reste vient surtout du bruit qui remonte
  doucement autour des mots (descente lente du gain, voulue pour ne pas couper les fins de phrases),
  pas de sifflements : des variantes à lissage plus fort ne changent rien à la mesure.
- Limites : une seule vraie voix (et sa version aiguë) ; bruits fabriqués (pas de vrai vent
  enregistré) ; PESQ, POLQA et DNSMOS non mesurés (outils absents de l'espace de travail) ;
  RNNoise et DeepFilterNet non mesurés (paquets non installables ici). À confirmer à l'oreille.
- Bruits variables (brouhaha, vaisselle) : seulement -5 dB. Un réseau comme DeepFilterNet ferait
  mieux ; c'est le prix d'un traitement léger, local et sans téléchargement.
