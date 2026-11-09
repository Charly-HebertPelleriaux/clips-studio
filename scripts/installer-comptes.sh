#!/usr/bin/env bash
# Installe la bibliothèque officielle de Supabase pour les comptes (connexion par lien e-mail).
# Gratuit, licence MIT, version fixée. Compte rendu : PROJET/comptes-installation.txt
DOSSIER_PROJET="$(cd "$(dirname "$0")/.." && pwd)"
JOURNAL="$(dirname "$DOSSIER_PROJET")/comptes-installation.txt"
cd "$DOSSIER_PROJET" || exit 1
{
  echo "== $(date)"
  npm install --save-exact @supabase/supabase-js@2.118.0 \
    && echo "OK : bibliotheque des comptes installee." \
    || echo "ECHEC : installation impossible."
} 2>&1 | tee "$JOURNAL"
