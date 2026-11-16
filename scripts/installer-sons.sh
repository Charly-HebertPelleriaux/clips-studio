#!/usr/bin/env bash
# Installe la reconnaissance des sons (rires, applaudissements, acclamations, musique…), gratuite
# (licence Apache 2.0), entièrement dans le navigateur : le son ne quitte pas l'ordinateur.
#   1. le paquet @mediapipe/tasks-audio (même version que @mediapipe/tasks-vision si elle existe) ;
#   2. copie de ses fichiers dans public/mediapipe (servis par le site lui-même) ;
#   3. téléchargement du modèle YAMNet (521 catégories de sons) depuis le dépôt officiel de Google.
# Compte rendu : clips-studio/logs-sons.txt (non envoyé sur GitHub).
DOSSIER_PROJET="$(cd "$(dirname "$0")/.." && pwd)"
JOURNAL="$DOSSIER_PROJET/logs-sons.txt"
URL_MODELE="https://storage.googleapis.com/mediapipe-models/audio_classifier/yamnet/float32/1/yamnet.tflite"
MODELE="public/mediapipe/models/yamnet.tflite"
cd "$DOSSIER_PROJET" || exit 1
{
  echo "== $(date)"
  echo "== 1/3 Installation du paquet @mediapipe/tasks-audio"
  VERSION="$(node -p "require('./node_modules/@mediapipe/tasks-vision/package.json').version" 2>/dev/null)"
  if [ -n "$VERSION" ] && npm install --save-exact "@mediapipe/tasks-audio@$VERSION"; then
    echo "Version $VERSION (identique au reperage des visages)."
  else
    echo "Version $VERSION introuvable pour les sons : installation de la derniere version."
    npm install --save-exact @mediapipe/tasks-audio || { echo "ECHEC : installation du paquet."; exit 1; }
  fi
  echo "== 2/3 Copie des fichiers"
  node scripts/copier-mediapipe.mjs || { echo "ECHEC : copie des fichiers."; exit 1; }
  echo "== 3/3 Telechargement du modele YAMNet"
  mkdir -p public/mediapipe/models
  curl -fL --retry 2 -o "$MODELE" "$URL_MODELE" || { echo "ECHEC : telechargement du modele."; exit 1; }
  TAILLE=$(wc -c < "$MODELE")
  echo "Modele : $TAILLE octets"
  echo "== Verification"
  node -p "const p=require('./node_modules/@mediapipe/tasks-audio/package.json'); 'Paquet ' + p.version + ', main=' + p.main + ', module=' + p.module"
  ls -la node_modules/@mediapipe/tasks-audio node_modules/@mediapipe/tasks-audio/wasm public/mediapipe/audio public/mediapipe/wasm-audio
  if [ "$TAILLE" -gt 1000000 ] && [ -f public/mediapipe/audio/tasks-audio.js ]; then
    echo "OK : reconnaissance des sons installee. Relancez le serveur (Ctrl+C puis npm run dev)."
  else
    echo "ATTENTION : installation incomplete (voir ci-dessus)."
  fi
} 2>&1 | tee "$JOURNAL"
