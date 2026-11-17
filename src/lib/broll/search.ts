/**
 * B-Roll automatiques (offres Pro et Ultra) : recherche de vidéos d'illustration dans les banques
 * libres de droits Pexels et Pixabay, par la fonction serveur « broll » (les clés restent sur le
 * serveur). Ce module envoie les mots-clés, puis contrôle ce qui revient : seules des adresses
 * https de Pexels, Vimeo (fichiers Pexels) ou Pixabay sont gardées.
 *
 * Les vidéos elles-mêmes sont téléchargées plus tard, directement depuis ces banques, par le
 * navigateur : l'aperçu léger pour le studio, le fichier HD seulement à l'export.
 */
import { t } from "../../i18n";
import { aiConfigured, functionHeaders, functionUrl, sessionExpiredMessage } from "../ai/config";
import { OfferLimitError } from "../offer";

export type BrollProvider = "pexels" | "pixabay";

export interface BrollRendition {
  url: string;
  width: number;
  height: number;
}

/** Vidéo candidate, dans la même forme quelle que soit la banque. */
export interface BrollCandidate {
  provider: BrollProvider;
  id: string;
  /** Page de la vidéo sur la banque (crédit, lien). */
  page: string;
  author: string;
  authorUrl: string | null;
  /** Durée, en secondes. */
  duration: number;
  /** Vignette (image fixe). */
  thumb: string;
  /** Fichier léger : aperçu dans le studio. */
  preview: BrollRendition;
  /** Fichier HD : téléchargé seulement à l'export. */
  hd: BrollRendition;
}

/** Mots-clés par demande (comme la fonction serveur), longueur d'un mot-clé. */
export const BROLL_MAX_QUERIES = 30;
const MAX_QUERY = 60;
const MIN_QUERY = 2;

/** Adresses acceptées pour les vidéos et les vignettes. */
const MEDIA_HOSTS = ["pexels.com", "vimeo.com", "pixabay.com"];

export function isBrollMediaUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && MEDIA_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
}

/**
 * Mot-clé propre, IDENTIQUE à `normalizeQuery` de la fonction serveur (les résultats reviennent
 * rangés sous cette forme) : minuscules, lettres, chiffres, espaces et tirets, 60 caractères au plus.
 */
export function normalizeBrollQuery(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY)
    .trim();
}

export const brollQueryReady = (q: string) => q.replace(/[\s-]/g, "").length >= MIN_QUERY;

const positive = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0;

function checkRendition(raw: unknown): BrollRendition | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (!isBrollMediaUrl(r.url) || !positive(r.width) || !positive(r.height)) return null;
  return { url: r.url, width: Math.round(r.width as number), height: Math.round(r.height as number) };
}

/** Contrôle d'une candidate renvoyée par le serveur ; null si elle est incomplète ou suspecte. */
export function checkCandidate(raw: unknown): BrollCandidate | null {
  const c = (raw ?? {}) as Record<string, unknown>;
  const provider = c.provider === "pexels" || c.provider === "pixabay" ? c.provider : null;
  const preview = checkRendition(c.preview);
  const hd = checkRendition(c.hd);
  if (!provider || !preview || !hd || !isBrollMediaUrl(c.page) || !isBrollMediaUrl(c.thumb) || !positive(c.duration)) return null;
  if (typeof c.id !== "string" && typeof c.id !== "number") return null;
  return {
    provider,
    id: String(c.id).slice(0, 40),
    page: c.page,
    author: typeof c.author === "string" && c.author.trim() ? c.author.trim().slice(0, 80) : provider === "pexels" ? "Pexels" : "Pixabay",
    authorUrl: isBrollMediaUrl(c.authorUrl) ? c.authorUrl : null,
    duration: c.duration as number,
    thumb: c.thumb,
    preview,
    hd,
  };
}

export class BrollError extends Error {}

/**
 * Cherche des vidéos pour chaque mot-clé. Renvoie, pour chaque mot-clé NORMALISÉ, les candidates
 * contrôlées (liste vide si rien ne convient). Une seconde tentative après 2 s si la connexion a
 * sauté ou si le service est surchargé.
 */
export async function searchBroll(rawQueries: readonly string[], signal?: AbortSignal): Promise<Map<string, BrollCandidate[]>> {
  if (!aiConfigured) throw new BrollError(t.errors.analysisNotConfigured);
  const queries = [...new Set(rawQueries.map(normalizeBrollQuery))].filter(brollQueryReady).slice(0, BROLL_MAX_QUERIES);
  const out = new Map<string, BrollCandidate[]>();
  if (!queries.length) return out;

  const headers = { ...(await functionHeaders()), "Content-Type": "application/json" };
  const body = JSON.stringify({ queries });
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 2000));
    if (signal?.aborted) throw new BrollError(t.broll.cancelled);
    try {
      res = await fetch(functionUrl("broll"), { method: "POST", headers, body, signal });
    } catch {
      if (signal?.aborted) throw new BrollError(t.broll.cancelled);
      res = null;
      continue;
    }
    if (![500, 502, 504].includes(res.status)) break;
  }
  if (!res) throw new BrollError(t.broll.offline);
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; results?: unknown };
  if (res.status === 401) throw new BrollError(sessionExpiredMessage());
  if (res.status === 403 && data.code === "broll-plan" && data.error) throw new OfferLimitError(data.error);
  if (res.status === 404) throw new BrollError(t.broll.notDeployed);
  if (data.code === "not-configured") throw new BrollError(t.broll.notConfigured);
  if (!res.ok) throw new BrollError(data.error ?? t.broll.failed(res.status));

  const results = (data.results ?? {}) as Record<string, unknown>;
  for (const q of queries) {
    const list = Array.isArray(results[q]) ? (results[q] as unknown[]) : [];
    out.set(q, list.map(checkCandidate).filter((c): c is BrollCandidate => c !== null));
  }
  return out;
}
