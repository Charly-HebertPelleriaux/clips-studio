/**
 * Sous-titres d'une vidéo de la chaîne connectée → transcription Clips Studio (étape 6.4).
 *
 * Moyen officiel : captions.list (50 unités) puis captions.download (200 unités), autorisé au
 * propriétaire de la vidéo. Aucun son n'est envoyé, aucune minute d'IA n'est consommée.
 *
 * YouTube donne le minutage par phrase (et parfois par mot dans les sous-titres automatiques) :
 * quand il manque, chaque phrase est répartie sur ses mots selon leur longueur. C'est assez
 * précis pour trouver les moments forts ; le minutage exact viendra du fichier (étape 6.6).
 *
 * Tout ce qui lit les réponses est « pur » (tests/youtube-captions.test.ts).
 */
import type { Transcript, TranscriptWord } from "./ai/transcript";
import type { LanguageCode } from "./languages";
import { apiErrorKind, YouTubeApiError } from "./youtube-account";

export type CaptionKind = "standard" | "asr";

export interface CaptionTrack {
  id: string;
  /** Code de langue de YouTube (« fr », « fr-FR », « en-US »…). */
  language: string;
  /** standard : ajoutés par le créateur ; asr : automatiques (reconnaissance vocale de YouTube). */
  kind: CaptionKind;
  name: string;
}

export interface CaptionCue {
  start: number;
  end: number;
  text: string;
  /** Mots avec leur instant de début, quand YouTube les fournit (sous-titres automatiques). */
  words?: { text: string; start: number }[];
}

/** Code YouTube → langue prise en charge par Clips Studio (« fr-CA » → « fr »), sinon null. */
export function captionLanguage(code: string): LanguageCode | null {
  const base = code.trim().toLowerCase().split(/[-_]/)[0];
  return base === "fr" || base === "en" ? base : null;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/**
 * Réponse de captions.list → pistes utilisables. Écarte les brouillons, les pistes pas encore
 * prêtes (en cours de traitement ou en échec) et les sous-titres « forcés » (passages en langue
 * étrangère seulement : pas le texte complet).
 */
export function parseCaptionTracks(data: unknown): CaptionTrack[] {
  const out: CaptionTrack[] = [];
  for (const raw of (obj(data).items as unknown[] | undefined) ?? []) {
    const it = obj(raw);
    const s = obj(it.snippet);
    const id = str(it.id);
    const kind = str(s.trackKind).toLowerCase();
    const status = str(s.status).toLowerCase();
    if (!id || s.isDraft === true) continue;
    if (status && status !== "serving") continue;
    if (kind !== "standard" && kind !== "asr") continue;
    out.push({ id, language: str(s.language), kind, name: str(s.name) });
  }
  return out;
}

/**
 * Meilleure piste : celle du créateur en français ou en anglais, puis les sous-titres
 * automatiques en français ou en anglais. Une piste dans une autre langue n'est prise
 * qu'en dernier recours (l'analyse des moments n'est réglée que pour le français et l'anglais).
 */
export function pickCaptionTrack(tracks: CaptionTrack[]): CaptionTrack | null {
  const rank = (t: CaptionTrack) => (t.kind === "standard" ? 0 : 1) + (captionLanguage(t.language) ? 0 : 2);
  return [...tracks].sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

// ---------- Lecture du WebVTT ----------

/** « 01:02:03.450 » ou « 02:03.450 » → secondes ; NaN si illisible. */
export function parseTimestamp(text: string): number {
  const m = /^(?:(\d+):)?(\d{1,2}):(\d{2})[.,](\d{1,3})$/.exec(text.trim());
  if (!m) return NaN;
  const [, h, min, s, ms] = m;
  return Number(h ?? 0) * 3600 + Number(min) * 60 + Number(s) + Number(ms.padEnd(3, "0")) / 1000;
}

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", "#39": "'" };
const decode = (text: string) => text.replace(/&(amp|lt|gt|quot|apos|nbsp|#39);/g, (_, e: string) => ENTITIES[e]);

/**
 * Retire ce qui n'est pas de la parole : [Musique], [Applaudissements], (rires), ♪,
 * les « >> » des changements de personne et les tirets de dialogue.
 */
export function cleanCaptionText(text: string): string {
  return decode(text)
    .replace(/\[[^\]]*\]/g, " ")
    .replace(/\((?:rires?|musique|applaudissements|laughs?|laughter|music|applause)[^)]*\)/gi, " ")
    .replace(/[♪♫]/g, " ")
    .replace(/(^|\s)>>+/g, " ")
    .replace(/(^|\n)\s*-\s+/g, "$1")
    .replace(/\s+/g, " ")
    .trim();
}

/** Ligne avec minutage par mot (« Bonjour<00:00:01.200><c> à</c><00:00:01.500><c> tous</c> »). */
function wordsOfTimedLine(line: string, cueStart: number): { text: string; start: number }[] | null {
  if (!/<\d{1,2}:\d{2}[:.]/.test(line)) return null;
  const words: { text: string; start: number }[] = [];
  let at = cueStart;
  for (const part of line.split(/(<\d[\d:.]*>)/)) {
    const stamp = /^<([\d:.]+)>$/.exec(part);
    if (stamp) {
      const t = parseTimestamp(stamp[1]);
      if (!Number.isNaN(t)) at = t;
      continue;
    }
    const text = cleanCaptionText(part.replace(/<[^>]*>/g, ""));
    for (const w of text.split(" ").filter(Boolean)) words.push({ text: w, start: at });
  }
  return words;
}

/**
 * Fichier WebVTT → phrases. `rolling` (sous-titres automatiques de YouTube) : chaque bloc y
 * répète la ligne précédente pendant qu'une nouvelle s'écrit, et des blocs de 10 ms ne servent
 * qu'à la transition ; ces doublons sont écartés. Les sous-titres du créateur sont lus tels quels.
 */
export function parseVtt(vtt: string, rolling = false): CaptionCue[] {
  // Lecture ligne par ligne : une ligne vide au milieu d'un bloc ne le coupe pas en deux.
  const lines = vtt.replace(/\r\n?/g, "\n").replace(/^\uFEFF/, "").split("\n");
  const blocks: { timing: string; raw: string[] }[] = [];
  lines.forEach((line, i) => {
    if (line.includes("-->")) blocks.push({ timing: line, raw: [] });
    else if (blocks.length && line.trim() && !(lines[i + 1] ?? "").includes("-->")) blocks[blocks.length - 1].raw.push(line);
    // une ligne suivie d'un minutage est l'identifiant du bloc suivant : ignorée
  });

  const cues: CaptionCue[] = [];
  let previousLines: string[] = [];
  for (const { timing, raw } of blocks) {
    const [from, rest] = timing.split("-->");
    const start = parseTimestamp(from);
    const end = parseTimestamp((rest ?? "").trim().split(/\s+/)[0] ?? "");
    if (Number.isNaN(start) || Number.isNaN(end) || end < start) continue;
    const plain = raw.map((l) => cleanCaptionText(l.replace(/<[^>]*>/g, "")));
    // Lignes déjà affichées dans le bloc précédent : ce n'est pas une nouvelle parole.
    const fresh = raw.filter((_, i) => plain[i] && !(rolling && previousLines.includes(plain[i])));
    previousLines = plain.filter(Boolean);
    if (end - start < 0.05 || fresh.length === 0) continue;

    const timed = fresh.map((l) => wordsOfTimedLine(l, start));
    const text = cleanCaptionText(fresh.map((l) => l.replace(/<[^>]*>/g, "")).join(" "));
    if (!text) continue;
    const cue: CaptionCue = { start, end, text };
    if (timed.every((w) => w !== null)) cue.words = timed.flat() as { text: string; start: number }[];
    cues.push(cue);
  }
  return cues;
}

/**
 * Phrases → mots minutés. Mots fournis par YouTube : on garde leur début, la fin est le début
 * du mot suivant. Sinon, la durée de la phrase est répartie selon la longueur des mots.
 * Une phrase qui déborde sur la suivante est raccourcie (pas de mots qui se chevauchent).
 */
export function cuesToWords(cues: CaptionCue[]): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  cues.forEach((cue, i) => {
    const next = cues[i + 1];
    const end = Math.max(cue.start, Math.min(cue.end, next ? next.start : cue.end));
    if (cue.words && cue.words.length) {
      cue.words.forEach((w, j) => {
        const start = Math.min(Math.max(w.start, cue.start), end);
        const after = cue.words![j + 1]?.start ?? end;
        out.push({ text: w.text, start, end: Math.max(start, Math.min(after, end)) });
      });
      return;
    }
    const words = cue.text.split(" ").filter(Boolean);
    const weights = words.map((w) => w.length + 1);
    const total = weights.reduce((a, b) => a + b, 0);
    let at = cue.start;
    words.forEach((text, j) => {
      const length = ((end - cue.start) * weights[j]) / total;
      out.push({ text, start: at, end: at + length });
      at += length;
    });
  });
  return out.map((w) => ({ text: w.text, start: round(w.start), end: round(w.end) }));
}

const round = (t: number) => Math.round(t * 1000) / 1000;

/** Fichier WebVTT de la piste choisie → transcription au format de Clips Studio. */
export function captionsToTranscript(vtt: string, track: CaptionTrack, now = Date.now()): Transcript {
  return {
    version: 1,
    language: captionLanguage(track.language),
    words: cuesToWords(parseVtt(vtt, track.kind === "asr")),
    model: `youtube-captions:${track.kind}`,
    createdAt: now,
  };
}

/** Clé de la transcription d'une vidéo YouTube dans le stockage du navigateur. */
export const youtubeTranscriptKey = (videoId: string) => `youtube:${videoId}`;

// ---------- Appels à l'API (navigateur) ----------

const API = "https://www.googleapis.com/youtube/v3";

async function request(token: string, url: string, signal?: AbortSignal): Promise<Response> {
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new YouTubeApiError("network");
  }
  if (!res.ok) {
    let body: unknown = null;
    try {
      body = await res.json();
    } catch {
      /* corps vide */
    }
    const kind = apiErrorKind(res.status, body);
    // captions.download refusé (souvent : sous-titres automatiques non publiés) : cas à part.
    if (url.includes("/captions/") && kind === "forbidden") throw new CaptionDownloadForbidden();
    if (url.includes("/captions/") && res.status === 404) throw new CaptionDownloadForbidden();
    throw new YouTubeApiError(kind);
  }
  return res;
}

/** YouTube refuse de fournir cette piste (il faut la publier dans YouTube Studio). */
export class CaptionDownloadForbidden extends Error {
  constructor() {
    super("youtube-captions:forbidden");
    this.name = "CaptionDownloadForbidden";
  }
}

/** Pistes de sous-titres d'une vidéo du propriétaire (50 unités de quota). */
export async function fetchCaptionTracks(token: string, videoId: string, signal?: AbortSignal): Promise<CaptionTrack[]> {
  const params = new URLSearchParams({ part: "snippet", videoId });
  const res = await request(token, `${API}/captions?${params}`, signal);
  return parseCaptionTracks(await res.json().catch(() => null));
}

/** Contenu WebVTT d'une piste (200 unités de quota). */
export async function downloadCaptionTrack(token: string, trackId: string, signal?: AbortSignal): Promise<string> {
  const res = await request(token, `${API}/captions/${encodeURIComponent(trackId)}?tfmt=vtt`, signal);
  return res.text();
}
