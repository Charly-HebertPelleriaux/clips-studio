#!/usr/bin/env bash
# Vérifie le projet puis, seulement si tout est au vert, l'enregistre (commit) et l'envoie sur GitHub.
#
# Utilisation depuis Git Bash :
#   bash ~/Desktop/PROJET/clips-studio/scripts/sauvegarder.sh "Titre de la sauvegarde"
#
# Le compte rendu est affiché et enregistré dans clips-studio/logs/sauvegarde.txt (non envoyé sur GitHub)

TITRE="$1"
if [ -z "$TITRE" ]; then
  echo "Indiquez un titre entre guillemets, par exemple :"
  echo '  bash scripts/sauvegarder.sh "Ajout de la page Clips"'
  exit 1
fi

DOSSIER_PROJET="$(cd "$(dirname "$0")/.." && pwd)"
JOURNAL="$DOSSIER_PROJET/logs/sauvegarde.txt"
cd "$DOSSIER_PROJET" || exit 1
mkdir -p logs

{
  echo "== $(date)"
  echo "== 1/3 Verification des types"
  # Types générés par la construction précédente : ils peuvent citer des pages supprimées
  # depuis. La construction (étape 3) les recrée à jour.
  rm -rf .next/types
  npm run typecheck || { echo "ECHEC : erreurs de types. Rien n'a ete enregistre."; exit 1; }
  echo "== 2/3 Tests"
  npm test || { echo "ECHEC : un test ne passe pas. Rien n'a ete enregistre."; exit 1; }
  echo "== 3/3 Construction du site"
  npm run build || { echo "ECHEC : la construction a echoue. Rien n'a ete enregistre."; exit 1; }

  echo "== Enregistrement"
  git add -A
  if git diff --cached --quiet; then
    echo "Aucun changement a enregistrer."
  else
    git commit -m "$TITRE" -m "Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>
Claude-Session: https://claude.ai/code/session_017MDk5Tz67v4tEbEwJte2r6" || exit 1
    git push || { echo "ATTENTION : enregistre sur le PC mais pas envoye sur GitHub."; exit 1; }
  fi
  echo "== Termine"
  git log --oneline --stat -1
} 2>&1 | tee "$JOURNAL"
