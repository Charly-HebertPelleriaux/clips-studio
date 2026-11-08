/**
 * Petit historique de visites, gardé UNIQUEMENT dans le navigateur
 * (localStorage). Rien n'est envoyé sur un serveur.
 *
 * Il sert à personnaliser la phrase d'accueil : nombre de visites,
 * date de la précédente, nombre de clips exportés.
 * Toutes les lectures et écritures sont protégées : si le navigateur
 * bloque le stockage (navigation privée…), l'accueil reste générique.
 */
import { PRODUCT } from "@/config/product";
import type { VisitHistory } from "./greeting";

const STORE_KEY = `${PRODUCT.fileSlug}:visits`;
/** Mémorise, pour la session en cours, l'historique tel qu'il était à l'arrivée. */
const SESSION_KEY = `${PRODUCT.fileSlug}:visit-session`;

interface Stored {
  visits: number;
  lastVisit: number | null;
  clipsExported: number;
}

const EMPTY: Stored = { visits: 0, lastVisit: null, clipsExported: 0 };

function read(): Stored {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return { ...EMPTY };
    const s = JSON.parse(raw) as Partial<Stored>;
    return {
      visits: Number.isFinite(s.visits) ? Number(s.visits) : 0,
      lastVisit: typeof s.lastVisit === "number" ? s.lastVisit : null,
      clipsExported: Number.isFinite(s.clipsExported) ? Number(s.clipsExported) : 0,
    };
  } catch {
    return { ...EMPTY };
  }
}

function write(s: Stored) {
  try {
    localStorage.setItem(STORE_KEY, JSON.stringify(s));
  } catch {
    /* stockage indisponible : on ignore */
  }
}

/**
 * Enregistre la visite (une fois par session de navigation) et renvoie
 * l'historique tel qu'il était AVANT cette visite.
 * Un simple rechargement de page ne compte pas comme une nouvelle visite.
 */
export function registerVisit(now: Date = new Date()): VisitHistory {
  try {
    const session = sessionStorage.getItem(SESSION_KEY);
    if (session) {
      const before = JSON.parse(session) as VisitHistory;
      // Le nombre de clips peut avoir changé pendant la session.
      return { ...before, clipsExported: read().clipsExported };
    }
  } catch {
    /* on continue sans mémoire de session */
  }
  const before = read();
  write({ ...before, visits: before.visits + 1, lastVisit: now.getTime() });
  try {
    sessionStorage.setItem(SESSION_KEY, JSON.stringify(before));
  } catch {
    /* ignore */
  }
  return before;
}

/** À appeler après chaque export réussi. */
export function recordClipExported() {
  const s = read();
  write({ ...s, clipsExported: s.clipsExported + 1 });
}
