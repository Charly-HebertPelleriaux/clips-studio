#!/usr/bin/env bash
# Installe MediaPipe (repérage des visages, gratuit, licence Apache 2.0) dans le projet :
#   1. le paquet @mediapipe/tasks-vision (version fixée) ;
#   2. copie de ses fichiers WebAssembly dans public/mediapipe/wasm (servis par le site lui-même) ;
#   3. téléchargement du modèle de visages « longue portée » (≈ 1 Mo) depuis le dépôt officiel de Google.
# Compte rendu : PROJET/mediapipe-installation.txt
DOSSIER_PROJET="$(cd "$(dirname "$0")/.." && pwd)"
JOURNAL="$(dirname "$DOSSIER_PROJET")/mediapipe-installation.txt"
MODELE="blaze_face_full_range"
URL_MODELE="https://storage.googleapis.com/mediapipe-models/face_detector/$MODELE/float16/1/$MODELE.tflite"
cd "$DOSSIER_PROJET" || exit 1
{
  echo "== $(date)"
  echo "== 1/3 Installation du paquet @mediapipe/tasks-vision"
  npm install --save-exact @mediapipe/tasks-vision@1.2.2 || { echo "ECHEC : installation du paquet."; exit 1; }
  echo "== 2/3 Copie des fichiers WebAssembly"
  node scripts/copier-mediapipe.mjs || { echo "ECHEC : copie des fichiers."; exit 1; }
  echo "== 3/3 Telechargement du modele de visages"
  mkdir -p public/mediapipe/models
  curl -fL --retry 2 -o "public/mediapipe/models/$MODELE.tflite" "$URL_MODELE" || { echo "ECHEC : telechargement du modele."; exit 1; }
  TAILLE=$(wc -c < "public/mediapipe/models/$MODELE.tflite")
  echo "Modele : $TAILLE octets (attendu : 1083786)"
  ls -la public/mediapipe/wasm
  if [ "$TAILLE" = "1083786" ]; then
    echo "OK : MediaPipe est installe. Relancez le serveur (Ctrl+C puis npm run dev)."
  else
    echo "ATTENTION : taille du modele inattendue."
  fi
} 2>&1 | tee "$JOURNAL"
