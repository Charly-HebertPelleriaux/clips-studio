/**
 * Phrase d'accueil personnalisée.
 *
 * Fonction « pure » : elle reçoit le contexte (heure, historique de visites,
 * projet ouvert) et renvoie le texte à afficher. Rien n'est lu ni écrit ici,
 * ce qui permet de la tester et de modifier les phrases sans risque.
 * Pour changer le ton ou ajouter une règle, c'est ce fichier qu'on modifie.
 */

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
  if (h >= 5 && h < 12) return "Bonjour";
  if (h >= 12 && h < 18) return "Bon après-midi";
  return "Bonsoir";
}

function sameDay(a: Date, b: Date): boolean {
  return (
    a.getFullYear() === b.getFullYear() &&
    a.getMonth() === b.getMonth() &&
    a.getDate() === b.getDate()
  );
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n > 1 ? "s" : ""}`;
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
      title: `${hello} ! On reprend où vous en étiez ?`,
      subtitle:
        openProject.clips > 0
          ? `« ${openProject.name} » vous attend avec ${plural(openProject.clips, "extrait")}.`
          : `« ${openProject.name} » est ouvert, prêt à être découpé.`,
      action: { label: "Reprendre le montage", href: "/studio" },
    };
  }

  // 2. Le titre dépend surtout de la fréquence des visites.
  let title: string;
  if (history.visits === 0) title = `${hello} et bienvenue !`;
  else if (last && sameDay(last, now)) title = "Vous revoilà !";
  else if (daysAway !== null && daysAway >= 14) title = `${hello} ! Ça faisait longtemps, ravi de vous revoir.`;
  else title = `${hello} ! Ravi de vous retrouver.`;

  // 3. La seconde phrase s'adapte au moment et à l'historique.
  let subtitle: string;
  if (history.visits === 0) {
    subtitle = "Déposez une vidéo longue, repartez avec des clips prêts à publier.";
  } else if (hour >= 23 || hour < 5) {
    subtitle = "Séance de montage nocturne ? On fait vite et bien.";
  } else if (history.clipsExported > 0) {
    subtitle = `Déjà ${plural(history.clipsExported, "clip")} créé${history.clipsExported > 1 ? "s" : ""} ici. Prêt pour les suivants ?`;
  } else if (day === 1 && hour < 12) {
    subtitle = "Nouvelle semaine, nouveaux clips.";
  } else if (day === 5 && hour >= 14) {
    subtitle = "Un dernier clip avant le week-end ?";
  } else {
    subtitle = "Une nouvelle vidéo à transformer en clips ?";
  }

  return { title, subtitle };
}
