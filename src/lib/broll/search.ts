/**
 * B-Roll automatiques (offres Pro et Ultra) : appel à la fonction serveur « broll ».
 *
 * Le navigateur envoie le texte DÉJÀ transcrit des clips (jamais la vidéo ni le son) ; le serveur
 * fait choisir les passages à illustrer par Gemini, cherche des vidéos dans Pixabay (clé gardée sur
 * le serveur) et renvoie, pour chaque passage, des vidéos candidates. Ce module contrôle tout ce
 * qui revient : instants dans le clip, seules des adresses https de Pixabay.
 *
 * Les vidéos elles-mêmes sont téléchargées ensuite, directement depuis Pixabay, par le navigateur :
 * l'aperçu léger pour le studio, le fichier HD seulement à l'export.
 */
import { t } from "../../i18n";
import { aiConfigured, functionHeaders, functionUrl, sessionExpiredMessage } from "../ai/config";
import type { BrollMedia, BrollRendition } from "../edit-plan";
import { OfferLimitError } from "../offer";

export type BrollCandidate = BrollMedia;

/** Clips envoyés par demande (comme la fonction serveur). */
export const BROLL_MAX_CLIPS = 10;
const MAX_QUERY = 60;

export function isBrollMediaUrl(url: unknown): url is string {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && (u.hostname === "pixabay.com" || u.hostname.endsWith(".pixabay.com"));
  } catch {
    return false;
  }
}

/**
 * Mot-clé propre, IDENTIQUE à `normalizeQuery` de la fonction serveur : minuscules, lettres,
 * chiffres, espaces et tirets, 60 caractères au plus.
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

const positive = (n: unknown) => typeof n === "number" && Number.isFinite(n) && n > 0;

function checkRendition(raw: unknown): BrollRendition | null {
  const r = (raw ?? {}) as Record<string, unknown>;
  if (!isBrollMediaUrl(r.url) || !positive(r.width) || !positive(r.height)) return null;
  return { url: r.url, width: Math.round(r.width as number), height: Math.round(r.height as number) };
}

/** Contrôle d'une vidéo renvoyée par le serveur ; null si elle est incomplète ou suspecte. */
export function checkCandidate(raw: unknown): BrollCandidate | null {
  const c = (raw ?? {}) as Record<string, unknown>;
  const preview = checkRendition(c.preview);
  const hd = checkRendition(c.hd);
  if (c.provider !== "pixabay" || !preview || !hd || !isBrollMediaUrl(c.page) || !isBrollMediaUrl(c.thumb) || !positive(c.duration)) return null;
  if (typeof c.id !== "string" && typeof c.id !== "number") return null;
  return {
    provider: "pixabay",
    id: String(c.id).slice(0, 40),
    page: c.page,
    author: typeof c.author === "string" && c.author.trim() ? c.author.trim().slice(0, 80) : "Pixabay",
    authorUrl: isBrollMediaUrl(c.authorUrl) ? c.authorUrl : null,
    duration: c.duration as number,
    thumb: c.thumb,
    preview,
    hd,
  };
}

/** Clip envoyé : identifiant, bornes et transcription horodatée (secondes de la vidéo source). */
export interface BrollClipRequest {
  id: string;
  start: number;
  end: number;
  lines: { t: number; text: string }[];
}

/** Passage proposé par le serveur, avec ses vidéos candidates contrôlées. */
export interface ProposedSlot {
  start: number;
  end: number;
  query: string;
  why: string;
  candidates: BrollCandidate[];
}

/** Contrôle des passages d'un clip : instants à l'intérieur du clip, durée raisonnable, dans l'ordre. */
export function checkProposedSlots(raw: unknown, clip: { start: number; end: number }): ProposedSlot[] {
  if (!Array.isArray(raw)) return [];
  const out: ProposedSlot[] = [];
  for (const item of raw) {
    const s = (item ?? {}) as Record<string, unknown>;
    const start = Number(s.start);
    const end = Number(s.end);
    if (!Number.isFinite(start) || !Number.isFinite(end)) continue;
    if (start < clip.start || end > clip.end || end - start < 1 || end - start > 8) continue;
    if (out.some((o) => start < o.end && end > o.start)) continue;
    const query = normalizeBrollQuery(typeof s.query === "string" ? s.query : "");
    if (!query) continue;
    out.push({
      start,
      end,
      query,
      why: typeof s.why === "string" ? s.why.replace(/\s+/g, " ").trim().slice(0, 80) : "",
      candidates: (Array.isArray(s.candidates) ? s.candidates : []).map(checkCandidate).filter((c): c is BrollCandidate => c !== null),
    });
    if (out.length >= 3) break;
  }
  return out.sort((a, b) => a.start - b.start);
}

export class BrollError extends Error {}

/**
 * Demande les B-Roll de quelques clips (10 au plus). Renvoie, pour chaque clip envoyé, les passages
 * proposés (liste vide : rien à illustrer). Une seconde tentative après 2 s si la connexion a sauté
 * ou si le service est surchargé.
 */
export async function requestBroll(
  clips: readonly BrollClipRequest[],
  options: { ui: "fr" | "en"; signal?: AbortSignal },
): Promise<Map<string, ProposedSlot[]>> {
  if (!aiConfigured) throw new BrollError(t.errors.analysisNotConfigured);
  const sent = clips.slice(0, BROLL_MAX_CLIPS);
  const out = new Map<string, ProposedSlot[]>();
  if (!sent.length) return out;

  const headers = { ...(await functionHeaders()), "Content-Type": "application/json" };
  const body = JSON.stringify({ ui: options.ui, clips: sent });
  let res: Response | null = null;
  for (let attempt = 0; attempt < 2; attempt++) {
    if (attempt > 0) await new Promise((r) => setTimeout(r, 2000));
    if (options.signal?.aborted) throw new BrollError(t.broll.cancelled);
    try {
      res = await fetch(functionUrl("broll"), { method: "POST", headers, body, signal: options.signal });
    } catch {
      if (options.signal?.aborted) throw new BrollError(t.broll.cancelled);
      res = null;
      continue;
    }
    if (![500, 502, 504].includes(res.status)) break;
  }
  if (!res) throw new BrollError(t.broll.offline);
  const data = (await res.json().catch(() => ({}))) as { error?: string; code?: string; clips?: unknown };
  if (res.status === 401) throw new BrollError(sessionExpiredMessage());
  if (res.status === 403 && data.code === "broll-plan" && data.error) throw new OfferLimitError(data.error);
  if (res.status === 404) throw new BrollError(t.broll.notDeployed);
  if (data.code === "not-configured") throw new BrollError(t.broll.notConfigured);
  if (!res.ok) throw new BrollError(data.error ?? t.broll.failed(res.status));

  const returned = new Map(
    (Array.isArray(data.clips) ? data.clips : []).map((c) => {
      const r = (c ?? {}) as Record<string, unknown>;
      return [String(r.id ?? ""), r.slots] as const;
    }),
  );
  for (const clip of sent) out.set(clip.id, checkProposedSlots(returned.get(clip.id), clip));
  return out;
}
