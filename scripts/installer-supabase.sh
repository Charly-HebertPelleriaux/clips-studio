#!/usr/bin/env bash
# Installe l'outil Supabase (ligne de commande) dans le projet, puis vérifie qu'il répond.
# Compte rendu : PROJET/supabase-installation.txt
DOSSIER_PROJET="$(cd "$(dirname "$0")/.." && pwd)"
JOURNAL="$(dirname "$DOSSIER_PROJET")/supabase-installation.txt"
cd "$DOSSIER_PROJET" || exit 1
{
  echo "== $(date)"
  echo "== 1/3 Installation du paquet supabase (outil de developpement)"
  npm install --save-dev supabase
  echo "== 2/3 Autorisation de son script d'installation (il telecharge l'outil depuis GitHub)"
  npm install-scripts approve supabase
  npm rebuild supabase
  echo "== 3/3 Verification"
  if npx --no-install supabase --version; then
    echo "OK : l'outil Supabase est installe."
  else
    echo "ECHEC : l'outil Supabase ne repond pas."
  fi
} 2>&1 | tee "$JOURNAL"
