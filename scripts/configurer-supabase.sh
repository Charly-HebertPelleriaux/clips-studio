#!/usr/bin/env bash
# Crée le fichier .env.local avec les deux valeurs PUBLIQUES du projet Supabase,
# sans risque d'erreur de nom de fichier. Les valeurs sont vérifiées avant d'être écrites.
# (Rien n'est enregistré dans un journal.)
DOSSIER_PROJET="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DOSSIER_PROJET" || exit 1

echo "Adresse du projet Supabase (exemple : https://abcd1234.supabase.co) :"
read -r URL
URL=$(printf '%s' "$URL" | tr -d '\r ' | sed 's#/*$##')
if ! printf '%s' "$URL" | grep -Eq '^https://[a-z0-9]+\.supabase\.co$'; then
  echo "ECHEC : adresse invalide. Elle doit ressembler a https://abcd1234.supabase.co"
  exit 1
fi

echo "Cle publique (« Publishable key », elle commence par sb_publishable_) :"
read -r KEY
KEY=$(printf '%s' "$KEY" | tr -d '\r ')
if ! printf '%s' "$KEY" | grep -Eq '^sb_publishable_[A-Za-z0-9_-]+$'; then
  echo "ECHEC : ce n'est pas une Publishable key. N'utilisez jamais la Secret key ici."
  exit 1
fi

printf 'NEXT_PUBLIC_SUPABASE_URL=%s\nNEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=%s\n' "$URL" "$KEY" > .env.local
echo "OK : fichier .env.local cree."
