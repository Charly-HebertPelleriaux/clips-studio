#!/usr/bin/env bash
# Vérification de l'environnement de développement (lecture seule : ne modifie rien).
# Lancement depuis Git Bash :  bash ~/Desktop/PROJET/clips-studio/scripts/verif-environnement.sh
# Résultat affiché à l'écran et enregistré dans clips-studio/logs/verif-environnement.txt

DOSSIER_SCRIPT="$(cd "$(dirname "$0")" && pwd)"
DOSSIER_PROJET="$(dirname "$DOSSIER_SCRIPT")"
RAPPORT="$DOSSIER_PROJET/logs/verif-environnement.txt"
mkdir -p "$DOSSIER_PROJET/logs"

ps() { powershell.exe -NoProfile -NonInteractive -Command "$1" < /dev/null; }

{
  echo "== Date"; date
  echo "== Windows"; cmd //c ver < /dev/null
  echo "== Node"; node -v
  echo "== npm"; npm -v
  echo "== Git"; git --version
  echo "== Identite Git"
  git config --global user.name > /dev/null && echo "nom: defini" || echo "nom: absent"
  git config --global user.email > /dev/null && echo "e-mail: defini" || echo "e-mail: absent"
  echo "== Connexion GitHub (Git Credential Manager)"; git credential-manager --version < /dev/null
  echo "== VS Code"; code --version < /dev/null | head -1
  echo "== Memoire vive (Go)"; ps "[math]::Round((Get-CimInstance Win32_ComputerSystem).TotalPhysicalMemory/1GB,1)"
  echo "== Processeur"; ps "(Get-CimInstance Win32_Processor).Name"
  echo "== Carte graphique"; ps "(Get-CimInstance Win32_VideoController).Name"
  echo "== Failles npm"; (cd "$DOSSIER_PROJET" && npm audit)
  echo "== Fin de la verification"
} 2>&1 | tee "$RAPPORT"

echo
echo "Rapport enregistre dans : $RAPPORT"
