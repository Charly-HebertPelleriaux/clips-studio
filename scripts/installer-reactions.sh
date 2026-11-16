#!/usr/bin/env bash
# Installe le repérage des réactions visibles (sourire, rire, surprise, bouche ouverte…), gratuit
# (licence Apache 2.0), entièrement dans le navigateur : la vidéo ne quitte pas l'ordinateur.
# Réutilise MediaPipe déjà installé pour le repérage des visages (@mediapipe/tasks-vision, ses
# fichiers WebAssembly dans public/mediapipe/wasm) : seul le modèle d'expressions est ajouté.
#   1. vérification de MediaPipe (sinon : lancez d'abord scripts/installer-mediapipe.sh) ;
#   2. téléchargement du modèle « Face Landmarker » (≈ 3,7 Mo) depuis le dépôt officiel de Google.
# Compte rendu : clips-studio/logs-reactions.txt (non envoyé sur GitHub).
DOSSIER_PROJET="$(cd "$(dirname "$0")/.." && pwd)"
JOURNAL="$DOSSIER_PROJET/logs-reactions.txt"
URL_MODELE="https://storage.googleapis.com/mediapipe-models/face_landmarker/face_landmarker/float16/1/face_landmarker.task"
MODELE="public/mediapipe/models/face_landmarker.task"
cd "$DOSSIER_PROJET" || exit 1
{
  echo "== $(date)"
  echo "== 1/2 Verification de MediaPipe (reperage des visages)"
  if [ ! -f node_modules/@mediapipe/tasks-vision/package.json ] || [ ! -f public/mediapipe/models/blaze_face_full_range.tflite ]; then
    echo "ECHEC : MediaPipe n'est pas installe. Lancez d'abord : bash scripts/installer-mediapipe.sh"
    exit 1
  fi
  node -p "'Paquet @mediapipe/tasks-vision ' + require('./node_modules/@mediapipe/tasks-vision/package.json').version"
  echo "== 2/2 Telechargement du modele d'expressions"
  mkdir -p public/mediapipe/models
  curl -fL --retry 2 -o "$MODELE" "$URL_MODELE" || { echo "ECHEC : telechargement du modele."; exit 1; }
  TAILLE=$(wc -c < "$MODELE")
  echo "Modele : $TAILLE octets"
  if [ "$TAILLE" -gt 1000000 ]; then
    echo "OK : reperage des reactions visibles installe. Relancez le serveur (Ctrl+C puis npm run dev)."
    echo "Essai : http://localhost:3000/diagnostic, section « Reactions visibles : banc d'essai »."
  else
    echo "ATTENTION : taille du modele inattendue."
  fi
} 2>&1 | tee "$JOURNAL"
