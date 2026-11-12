#!/usr/bin/env bash
# Ajoute l'ID client Google (valeur PUBLIQUE) dans .env.local, sans toucher aux valeurs Supabase.
# Sert au bouton « Connecter ma chaîne YouTube ». Le « Code secret du client » n'est JAMAIS demandé.
# (Rien n'est enregistré dans un journal.)
DOSSIER_PROJET="$(cd "$(dirname "$0")/.." && pwd)"
cd "$DOSSIER_PROJET" || exit 1

if [ ! -f .env.local ]; then
  echo "ECHEC : .env.local est introuvable. Lancez d'abord : bash scripts/configurer-supabase.sh"
  exit 1
fi

echo "ID client Google (il se termine par .apps.googleusercontent.com) :"
read -r ID
ID=$(printf '%s' "$ID" | tr -d '\r ')
if printf '%s' "$ID" | grep -Eq '^GOCSPX-'; then
  echo "ECHEC : ceci est le CODE SECRET du client. Ne le copiez nulle part. Il faut l'ID client."
  exit 1
fi
if ! printf '%s' "$ID" | grep -Eq '^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$'; then
  echo "ECHEC : ID invalide. Il doit ressembler a 123456789-abc123.apps.googleusercontent.com"
  exit 1
fi

# Retire une ancienne valeur, puis ajoute la nouvelle (en gardant le reste du fichier).
TEMP=$(mktemp)
grep -v '^NEXT_PUBLIC_GOOGLE_CLIENT_ID=' .env.local | tr -d '\r' > "$TEMP"
[ -s "$TEMP" ] && [ -n "$(tail -c 1 "$TEMP")" ] && echo >> "$TEMP"
printf 'NEXT_PUBLIC_GOOGLE_CLIENT_ID=%s\n' "$ID" >> "$TEMP"
mv "$TEMP" .env.local

echo "OK : ID client ajoute dans .env.local."
echo "Redemarrez le serveur (Ctrl+C puis npm run dev) pour qu'il soit pris en compte."
