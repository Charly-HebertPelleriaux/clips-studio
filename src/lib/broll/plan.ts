/**
 * B-Roll automatiques : règles pures (testées dans tests/broll.test.ts), sans réseau ni affichage.
 *
 * - `brollClipRequest` : ce qui est envoyé pour un clip (transcription déjà faite, sur ses bornes) ;
 * - `chooseBroll` : la meilleure vidéo pour chaque passage, jamais deux fois la même dans une vidéo ;
 * - `activeBroll` / `brollMediaTime` : quelle vidéo montrer à un instant, et à quel endroit de cette vidéo.
 *
 * Choix d'une vidéo (Pixabay propose surtout du paysage) : verticale d'abord, puis assez grande pour
 * remplir 1080 × 1920 une fois recadrée, assez longue pour tout le passage, puis l'ordre de
 * popularité de Pixabay.
 */
import { buildCues, type TranscriptWord } from "../ai/transcript";
import type { BrollMedia, BrollSlot, Clip, ClipBroll } from "../edit-plan";
import type { BrollClipRequest, ProposedSlot } from "./search";

/** Lignes envoyées au plus par clip (≈ 45 s de parole), comme la fonction serveur. */
const MAX_LINES = 40;
/** Autres propositions gardées par passage. */
export const BROLL_ALTERNATIVES = 7;

/** Transcription du clip, en lignes horodatées (secondes de la vidéo source). */
export function brollClipRequest(clip: Pick<Clip, "id" | "start" | "end">, words: readonly TranscriptWord[]): BrollClipRequest | null {
  const inside = words.filter((w) => w.end > clip.start && w.start < clip.end);
  const lines = buildCues([...inside], { maxChars: 140, maxWords: 30, maxDuration: 12, pauseSeconds: 1.2 })
    .map((c) => ({ t: Math.round(Math.max(clip.start, c.start) * 10) / 10, text: c.text.slice(0, 400) }))
    .filter((l) => l.text.trim())
    .slice(0, MAX_LINES);
  if (!lines.length) return null;
  return { id: clip.id, start: Math.round(clip.start * 100) / 100, end: Math.round(clip.end * 100) / 100, lines };
}

/** Intérêt d'une vidéo pour un passage de `length` secondes (plus haut = mieux). */
export function mediaScore(m: BrollMedia, length: number): number {
  const portrait = m.hd.height > m.hd.width;
  const fills = portrait ? m.hd.width >= 1080 : m.hd.height >= 1920;
  let score = 0;
  if (portrait) score += 3;
  if (fills) score += 2;
  else if (Math.min(m.hd.width, m.hd.height) >= 1080) score += 1;
  if (m.duration >= length) score += 2;
  return score;
}

/**
 * Passages proposés → passages du clip : pour chacun, la meilleure vidéo pas encore utilisée dans la
 * vidéo (`used`, complété au fur et à mesure) et les autres propositions. Un passage sans vidéo
 * convenable est gardé sans choix (rien n'est montré ; d'autres vidéos peuvent être choisies).
 */
export function chooseBroll(proposed: readonly ProposedSlot[], used: Set<string>, newId: () => string): BrollSlot[] {
  return proposed.map((p) => {
    const length = p.end - p.start;
    const fresh = p.candidates.filter((c) => !used.has(c.id));
    // Tri stable : à intérêt égal, l'ordre de Pixabay (popularité) est gardé.
    const ranked = fresh
      .map((c, i) => ({ c, i, s: mediaScore(c, length) }))
      .sort((a, b) => b.s - a.s || a.i - b.i)
      .map((x) => x.c);
    const choice = ranked[0] ?? null;
    if (choice) used.add(choice.id);
    return {
      id: newId(),
      start: p.start,
      end: p.end,
      query: p.query,
      why: p.why,
      choice,
      alternatives: ranked.slice(1, 1 + BROLL_ALTERNATIVES),
    };
  });
}

/** Vidéos déjà montrées dans les clips du projet (pour ne jamais en répéter une). */
export function usedBrollMedia(clips: readonly Pick<Clip, "broll">[]): Set<string> {
  const used = new Set<string>();
  for (const c of clips) for (const s of c.broll?.slots ?? []) if (s.choice) used.add(s.choice.id);
  return used;
}

/** Passage illustré (avec une vidéo) à l'instant `t`, à l'intérieur des bornes du clip ; sinon null. */
export function activeBroll(clip: Pick<Clip, "start" | "end" | "broll">, t: number): BrollSlot | null {
  if (clip.broll?.status !== "ready" || t < clip.start || t >= clip.end) return null;
  return clip.broll.slots.find((s) => s.choice && t >= s.start && t < s.end) ?? null;
}

/** Instant de la vidéo d'illustration à montrer : depuis son début, sans dépasser sa fin. */
export function brollMediaTime(slot: BrollSlot, t: number): number {
  const duration = slot.choice?.duration ?? 0;
  return Math.max(0, Math.min(t - slot.start, Math.max(0, duration - 0.05)));
}

/** Clip à illustrer : option activée à sa création, calcul pas encore fait. */
export const brollPending = (broll: ClipBroll | undefined) => broll?.status === "pending";

// ---------- Modifications dans le studio ----------

/** Durée d'un passage illustré modifié à la main (secondes). */
export const BROLL_MIN_SECONDS = 1;
export const BROLL_MAX_SECONDS = 8;
/** Pas des boutons Déplacer et Durée. */
export const BROLL_STEP = 0.5;

const tenth = (n: number) => Math.round(n * 10) / 10;

/** Retire un passage illustré. */
export function removeBrollSlot(broll: ClipBroll, slotId: string): ClipBroll {
  return { ...broll, slots: broll.slots.filter((s) => s.id !== slotId) };
}

/** Montre une autre vidéo pour ce passage ; l'ancienne rejoint les autres propositions. */
export function swapBrollMedia(broll: ClipBroll, slotId: string, mediaId: string): ClipBroll {
  return {
    ...broll,
    slots: broll.slots.map((s) => {
      if (s.id !== slotId) return s;
      const next = s.alternatives.find((m) => m.id === mediaId);
      if (!next) return s;
      const alternatives = [...(s.choice ? [s.choice] : []), ...s.alternatives.filter((m) => m.id !== mediaId)];
      return { ...s, choice: next, alternatives };
    }),
  };
}

/**
 * Déplace (`start` change, la durée reste) ou rallonge / raccourcit (`end` change) un passage.
 * Il reste dans le clip, sans toucher ses voisins, entre 1 et 8 s, jamais plus long que sa vidéo.
 */
export function adjustBrollSlot(
  broll: ClipBroll,
  clip: Pick<Clip, "start" | "end">,
  slotId: string,
  change: { start?: number; end?: number },
): ClipBroll {
  const slots = [...broll.slots].sort((a, b) => a.start - b.start);
  const i = slots.findIndex((s) => s.id === slotId);
  if (i < 0) return broll;
  const s = slots[i];
  const lo = Math.max(clip.start, slots[i - 1]?.end ?? -Infinity);
  const hi = Math.min(clip.end, slots[i + 1]?.start ?? Infinity);
  const maxLen = Math.min(BROLL_MAX_SECONDS, s.choice?.duration ?? BROLL_MAX_SECONDS, hi - lo);
  if (maxLen < BROLL_MIN_SECONDS) return broll;
  let start = s.start;
  let end = s.end;
  if (change.start !== undefined) {
    const len = Math.min(end - start, maxLen);
    start = Math.min(Math.max(change.start, lo), hi - len);
    end = start + len;
  } else if (change.end !== undefined) {
    end = Math.min(Math.max(change.end, start + BROLL_MIN_SECONDS), start + maxLen, hi);
  }
  const next = { ...s, start: tenth(start), end: tenth(end) };
  if (next.end - next.start < BROLL_MIN_SECONDS - 0.01) return broll;
  return { ...broll, slots: slots.map((x) => (x.id === slotId ? next : x)) };
}
