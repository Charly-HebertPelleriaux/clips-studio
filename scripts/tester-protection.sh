#!/usr/bin/env bash
# Vérifie que les fonctions serveur refusent les demandes qui ne viennent pas du site.
# N'utilise aucun quota : les demandes sont refusées avant d'atteindre Groq ou Gemini.
# Compte rendu : clips-studio/logs/test-protection.txt (non envoyé sur GitHub)
DOSSIER_PROJET="$(cd "$(dirname "$0")/.." && pwd)"
JOURNAL="$DOSSIER_PROJET/logs/test-protection.txt"
cd "$DOSSIER_PROJET" || exit 1
mkdir -p logs
{
  echo "== $(date)"
  URL=$(grep -E '^NEXT_PUBLIC_SUPABASE_URL=' .env.local 2>/dev/null | cut -d= -f2- | tr -d '\r ' | sed 's#/$##')
  CLE=$(grep -E '^NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=' .env.local 2>/dev/null | cut -d= -f2- | tr -d '\r ')
  if [ -z "$URL" ]; then echo "ECHEC : adresse Supabase introuvable dans .env.local."; exit 1; fi
  for FONCTION in transcribe analyze search vision; do
    for ORIGINE in "https://site-inconnu.example" "(aucune)"; do
      if [ "$ORIGINE" = "(aucune)" ]; then
        REPONSE=$(curl -s -w ' [code %{http_code}]' -X POST -H "apikey: $CLE" -H "Content-Type: text/plain" --data "x" "$URL/functions/v1/$FONCTION")
      else
        REPONSE=$(curl -s -w ' [code %{http_code}]' -X POST -H "apikey: $CLE" -H "Origin: $ORIGINE" -H "Content-Type: text/plain" --data "x" "$URL/functions/v1/$FONCTION")
      fi
      echo "$FONCTION, origine $ORIGINE : $REPONSE"
    done
  done
  echo "Attendu : code 403 et « Origine non autorisée. » pour chaque ligne."
} 2>&1 | tee "$JOURNAL"
