#!/usr/bin/env bash
# Envoie les fonctions serveur (dossier supabase/functions) sur le projet Supabase.
# Pré-requis : .env.local rempli, et « npx supabase login » fait une fois.
# Compte rendu : PROJET/supabase-deploiement.txt
DOSSIER_PROJET="$(cd "$(dirname "$0")/.." && pwd)"
JOURNAL="$(dirname "$DOSSIER_PROJET")/supabase-deploiement.txt"
cd "$DOSSIER_PROJET" || exit 1
{
  echo "== $(date)"
  URL=$(grep -E '^NEXT_PUBLIC_SUPABASE_URL=' .env.local 2>/dev/null | cut -d= -f2- | tr -d '\r ')
  REF=$(echo "$URL" | sed -E 's#https://([a-z0-9]+)\.supabase\.co/?#\1#')
  if [ -z "$REF" ] || [ "$REF" = "$URL" ]; then
    echo "ECHEC : adresse Supabase introuvable dans .env.local (NEXT_PUBLIC_SUPABASE_URL)."
    exit 1
  fi
  echo "Projet : $REF"
  # --yes : confirmation donnée d'avance (le script écrit dans un journal, il ne peut pas demander).
  npx --no-install supabase functions deploy transcribe --remote="$REF" --use-api --yes \
    && echo "OK : fonction transcribe en ligne." \
    || echo "ECHEC : le deploiement a echoue."
} 2>&1 | tee "$JOURNAL"
