#!/bin/bash
# Références : débruiteurs de FFmpeg 6.1.
# - afftdn-12 : réduction maximale 12 dB (comme « normal »), plancher de bruit RÉEL du cas donné
#   (avantage : notre moteur, lui, doit l'estimer) ;
# - afftdn-24 : même chose, 24 dB (réglage « fort », pour voir le prix d'un traitement agressif) ;
# - anlmdn : moyennes non locales, force 30.
cd "$(dirname "$0")/sets"
for d in */; do d=${d%/}
  nf=$(python3 -c "
import numpy as np; z=np.fromfile('$d/noise.f32',dtype=np.float32)
p=(z.astype(float)**2).mean(); print(int(round(max(-80,min(-20,10*np.log10(p) if p>0 else -80)))))")
  for m in "afftdn-12:afftdn=nr=12:nf=$nf" "afftdn-24:afftdn=nr=24:nf=$nf" "anlmdn:anlmdn=s=30"; do
    name=${m%%:*}; filt=${m#*:}
    ffmpeg -v error -y -f f32le -ar 48000 -ac 1 -i $d/noisy.f32 -af "$filt" -f f32le $d/out-$name.f32
  done
done
