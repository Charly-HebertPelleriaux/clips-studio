/**
 * Phrase d'accueil personnalisée.
 *
 * Fonction « pure » : elle reçoit le contexte (heure, historique de visites,
 * projet ouvert) et renvoie le texte à afficher. Rien n'est lu ni écrit ici,
 * ce qui permet de la tester et de modifier les phrases sans risque.
 * Pour ajouter une règle, c'est ce fichier qu'on modifie ; les phrases sont dans i18n/fr.ts et en.ts.
 */
import { t } from "../i18n";

export interface VisitHistory {
  /** Nombre de visites AVANT celle-ci (0 = première visite). */
  visits: number;
  /** Date de la visite précédente (millisecondes), ou null. */
  lastVisit: number | null;
  /** Nombre de clips exportés depuis le début. */
  clipsExported: number;
}

export interface GreetingContext {
  now: Date;
  history: VisitHistory;
  /** Projet ouvert dans cet onglet, s'il y en a un. */
  openProject?: { name: string; clips: number } | null;
}

export interface Greeting {
  title: string;
  subtitle: string;
  action?: { label: string; href: string };
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function salutation(now: Date): string {
  const h = now.getHours();
  if (h >= 5 && h < 12) return t.greeting.hello;
  if (h >= 12 && h < 18) return t.greeting.afternoon;
  return t.greeting.evening;
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

export function buildGreeting({ now, history, openProject }: GreetingContext): Greeting {
  const hello = salutation(now);
  const hour = now.getHours();
  const day = now.getDay(); // 0 = dimanche, 1 = lundi… 5 = vendredi
  const last = history.lastVisit !== null ? new Date(history.lastVisit) : null;
  const daysAway = last ? Math.floor((now.getTime() - last.getTime()) / DAY_MS) : null;

  // 1. Un projet est ouvert : on propose de reprendre, c'est le plus utile.
  if (openProject) {
    return {
      title: t.greeting.resumeTitle(hello),
      subtitle:
        openProject.clips > 0
          ? t.greeting.resumeWithClips(openProject.name, openProject.clips)
          : t.greeting.resumeEmpty(openProject.name),
      action: { label: t.greeting.resumeAction, href: "/studio" },
    };
  }

  // 2. Le titre dépend surtout de la fréquence des visites.
  let title: string;
  if (history.visits === 0) title = t.greeting.welcome(hello);
  else if (last && sameDay(last, now)) title = t.greeting.again;
  else if (daysAway !== null && daysAway >= 14) title = t.greeting.longTime(hello);
  else title = t.greeting.back(hello);

  // 3. La seconde phrase s'adapte au moment et à l'historique.
  let subtitle: string;
  if (history.visits === 0) {
    subtitle = t.greeting.firstVisit;
  } else if (hour >= 23 || hour < 5) {
    subtitle = t.greeting.night;
  } else if (history.clipsExported > 0) {
    subtitle = t.greeting.exported(history.clipsExported);
  } else if (day === 1 && hour < 12) {
    subtitle = t.greeting.monday;
  } else if (day === 5 && hour >= 14) {
    subtitle = t.greeting.friday;
  } else {
    subtitle = t.greeting.default;
  }

  return { title, subtitle };
}
