/**
 * Phrase d'accueil personnalisée (phrases de connivence).
 *
 * Fonction « pure » : elle reçoit le contexte (heure, historique de visites, projet ouvert) et
 * renvoie le texte à afficher. Rien n'est lu ni écrit ici, ce qui permet de la tester et de
 * modifier les phrases sans risque. Les phrases sont dans i18n/fr.ts et en.ts (listes : une est
 * tirée selon le jour et le nombre de visites, pour varier d'une visite à l'autre).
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
}

const DAY_MS = 24 * 60 * 60 * 1000;

export function salutation(now: Date): string {
  const h = now.getHours();
  if (h >= 5 && h < 12) return t.greeting.hello;
  if (h >= 12 && h < 18) return t.greeting.afternoon;
  return t.greeting.evening;
}

function sameDay(a: Date, b: Date): boolean {
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate();
}

/** Tirage stable : même jour et même nombre de visites, même phrase (pas de changement au rechargement). */
const pick = <T,>(list: readonly T[], seed: number): T => list[seed % list.length];

export function buildGreeting({ now, history, openProject }: GreetingContext): Greeting {
  const g = t.greeting;
  const hello = salutation(now);
  const hour = now.getHours();
  const day = now.getDay(); // 0 = dimanche, 1 = lundi… 6 = samedi
  const seed = history.visits + now.getDate();
  const last = history.lastVisit !== null ? new Date(history.lastVisit) : null;
  const daysAway = last ? Math.floor((now.getTime() - last.getTime()) / DAY_MS) : null;

  // 1. Un projet est ouvert : on le mentionne (le lien « Reprendre » est déjà sous le titre).
  if (openProject) {
    return {
      title: g.resumeTitle(hello),
      subtitle: openProject.clips > 0 ? g.resumeWithClips(openProject.name, openProject.clips) : g.resumeEmpty(openProject.name),
    };
  }

  // 2. Le titre dépend de la fréquence des visites.
  const longAway = daysAway !== null && daysAway >= 14;
  let title: string;
  if (history.visits === 0) title = g.welcome(hello);
  else if (last && sameDay(last, now)) title = pick(g.again, seed);
  else if (longAway) title = g.longTime(hello);
  else title = g.back(hello);

  // 3. La seconde phrase s'adapte au moment et à l'historique.
  let subtitle: string;
  if (history.visits === 0) subtitle = pick(g.firstVisit, seed);
  else if (hour >= 23 || hour < 5) subtitle = pick(g.night, seed);
  else if (longAway) subtitle = pick(g.longAbsence, seed);
  else if (history.clipsExported > 0 && seed % 2 === 0) subtitle = pick(g.exported, seed)(history.clipsExported);
  else if (day === 1 && hour < 12) subtitle = pick(g.monday, seed);
  else if (day === 5 && hour >= 14) subtitle = pick(g.friday, seed);
  else if (day === 0 || day === 6) subtitle = pick(g.weekend, seed);
  else if (seed % 3 === 0) subtitle = pick(g.default, seed);
  else if (hour < 12) subtitle = pick(g.morning, seed);
  else if (hour < 14) subtitle = pick(g.midday, seed);
  else if (hour < 18) subtitle = pick(g.afternoonTime, seed);
  else subtitle = pick(g.eveningTime, seed);

  return { title, subtitle };
}
