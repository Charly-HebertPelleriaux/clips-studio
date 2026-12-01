/**
 * Dessin des éléments ajoutés à l'image : texte d'accroche et sous-titres.
 *
 * La même fonction sert à l'aperçu du studio et à l'export : ce que l'on voit est ce que l'on obtient.
 * Les tailles sont proportionnelles au petit côté de l'image, donc identiques en 720p, en 1080p
 * et dans l'aperçu. Les fonctions de mise en page sont « pures » (tests/overlays.test.ts).
 *
 * Style inspiré des codes actuels de TikTok :
 * - sous-titres en TikTok Sans très gras, blanc cerné de noir avec une ombre douce ;
 *   en karaoké, le mot prononcé dans une pastille de couleur (orange par défaut, au choix)
 *   et des sous-titres courts (3 mots au plus) qui défilent au rythme de la voix ;
 * - en viral, les mots apparaissent un à un au rythme de la voix (rebond), flottent légèrement,
 *   brillent un peu, en majuscules, en dégradé vertical avec un relief sombre dessous (façon titre
 *   de « recap »), prennent une couleur selon leur sens et un émoji au-dessus des mots forts
 *   (choix des mots : lib/video/viral.ts) ;
 * - apparition « pop » (léger rebond) et disparition en fondu ;
 * - accroche façon texte TikTok : bandeau blanc arrondi, texte noir.
 * Les mots mal découpés par la transcription (« l' homme », « peut -être », ponctuation isolée…)
 * sont recollés à l'affichage, sans modifier la transcription enregistrée.
 */
import type { BrandFont } from "../brand/kit";
import { drawBrandMark, type BrandOverlay } from "../brand/logo";
import { isCamMode, validHexColor, type Clip, type Hook, type Rect, type SubtitleCue, type Subtitles, type SubtitleStyle } from "../edit-plan";
import { emojiOnly } from "../emoji";
import { CAM_FACE_BOTTOM_DEFAULT, camBand, fadesIn, GLIDING, segmentIndexAt, TRANSITION_SECONDS } from "../montage/geometry";
import { autoHookPlacement, HOOK_FACE_GAP, hookUsualTop, type HookPlacement } from "./hook-placement";
import { t as ui } from "../../i18n";
import { trailingLinks } from "../ai/sentences";
import { TONE_COLORS, viralPageMarks } from "./viral";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const STYLE = {
  text: "#ffffff",
  outline: "#000000",
  shadow: "rgba(0, 0, 0, 0.55)",
  /** Pastille du mot prononcé (karaoké) : l'orange de la marque. */
  accent: "#ff5a36",
  hookBox: "#ffffff",
  hookText: "#111113",
};

/** Apparition d'un sous-titre (rebond), en secondes. */
const POP_IN = 0.18;
/** Fondu de disparition d'un sous-titre, en secondes (après la fin de la parole). */
const FADE_OUT = 0.22;
/** Apparition de la pastille du mot prononcé (karaoké). */
const WORD_POP = 0.12;
/** Durée du fondu de disparition de l'accroche, en secondes. */
const HOOK_FADE = 0.25;

// Sous-titres viraux.
/** Apparition d'un mot (rebond), en secondes. */
const VIRAL_WORD_IN = 0.2;
/** Le mot apparaît un peu avant d'être prononcé : la transcription date souvent les mots en retard. */
const VIRAL_LEAD = 0.05;
/** Retour à la taille normale d'un mot une fois le suivant prononcé. */
const VIRAL_SETTLE = 0.18;
/** Disparition d'une page avant la suivante (mot par mot, dans la même phrase). */
const PAGE_EXIT = 0.1;
/** Apparition de l'émoji. */
const EMOJI_IN = 0.32;
/** Flottement : vitesse (radians par seconde) et amplitude (part de la taille du texte). */
const FLOAT_SPEED = (2 * Math.PI) / 2.6;
const FLOAT_AMPLITUDE = 0.028;

/** Polices d'émojis en couleur (macOS, Windows, Android / Linux). */
const EMOJI_FONTS = '"Apple Color Emoji", "Segoe UI Emoji", "Noto Color Emoji"';

/** Taille du texte des sous-titres (part du petit côté de l'image), selon le style. */
const CAPTION_SIZE: Record<SubtitleStyle, number> = { classic: 0.068, karaoke: 0.084, viral: 0.088 };

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));
const easeOutCubic = (p: number) => 1 - (1 - p) ** 3;
/** Dépasse un peu la cible puis revient : l'effet « pop ». */
const easeOutBack = (p: number) => {
  const c = 1.7;
  return 1 + (c + 1) * (p - 1) ** 3 + c * (p - 1) ** 2;
};

// ---------- Mise en page (pure) ----------

/** Coupe un texte en lignes qui tiennent dans `maxWidth` (un mot trop long reste seul sur sa ligne). */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  return wrapWords(text.trim().split(/\s+/).filter(Boolean), maxWidth, measure).map((l) => l.join(" "));
}

/**
 * Comme wrapText, mais avec des lignes de longueurs proches : on garde le même nombre de lignes
 * en réduisant la largeur au minimum (évite un mot seul sur la dernière ligne).
 */
export function balancedLines(words: string[], maxWidth: number, measure: (s: string) => number): string[][] {
  const greedy = wrapWords(words, maxWidth, measure);
  if (greedy.length < 2) return greedy;
  let lo = Math.max(...words.map(measure));
  let hi = maxWidth;
  for (let i = 0; i < 14 && hi - lo > 1; i++) {
    const mid = (lo + hi) / 2;
    if (wrapWords(words, mid, measure).length <= greedy.length) hi = mid;
    else lo = mid;
  }
  return wrapWords(words, hi, measure);
}

function wrapWords(words: string[], maxWidth: number, measure: (s: string) => number): string[][] {
  const lines: string[][] = [];
  let line: string[] = [];
  for (const word of words) {
    if (line.length && measure([...line, word].join(" ")) > maxWidth) {
      // Pas de ligne qui finit sur « de », « la »… quand ce mot tient sur la ligne suivante.
      const carry = line.slice(line.length - trailingLinks(line.map((text) => ({ text }))));
      const fits = carry.length > 0 && measure([...carry, word].join(" ")) <= maxWidth;
      lines.push(fits ? line.slice(0, -carry.length) : line);
      line = fits ? [...carry, word] : [word];
    } else {
      line.push(word);
    }
  }
  if (line.length) lines.push(line);
  return lines;
}

/**
 * Opacité de l'accroche à l'instant `t` (0 = invisible).
 * Visible dès la première image (souvent utilisée comme miniature), puis fondu en fin d'affichage.
 */
export function hookOpacity(hook: Hook | undefined, clipStart: number, clipEnd: number, t: number): number {
  if (!hook || !hook.text.trim()) return 0;
  const end = hook.duration === null ? clipEnd : Math.min(clipEnd, clipStart + hook.duration);
  if (t < clipStart - 0.001 || t > end) return 0;
  if (hook.duration === null) return 1;
  return Math.min(1, Math.max(0, (end - t) / HOOK_FADE));
}

/** Sous-titre affiché à l'instant `t`, s'il y en a un. */
export function activeCue(subtitles: Subtitles | undefined, t: number): SubtitleCue | null {
  if (!subtitles) return null;
  return subtitles.cues.find((c) => t >= c.start && t < c.end) ?? null;
}

// ---------- Accroche en écran partagé ----------

export interface SplitHookLayout {
  /** Part de l'écran partagé à cet instant (0 → 1 pendant le fondu d'entrée, 1 → 0 à la sortie). */
  weight: number;
  /** Jonction webcam / écran (part de la hauteur de l'image). */
  sep: number;
  /** Bas du visage du streamer (part de la hauteur de l'image). */
  faceBottom: number;
}

const smoothstep = (p: number) => p * p * (3 - 2 * p);

/**
 * Écran partagé affiché à l'instant `t` (null sinon). Suit exactement la composition dessinée :
 * même segment, même fondu de transition. Sert aux repères d'alignement (ce qui est à l'image
 * pendant qu'on déplace un élément) ; la place de l'accroche, elle, est choisie par `autoHookPlacement` (hook-placement.ts).
 */
export function splitHookLayout(clip: Clip, t: number): SplitHookLayout | null {
  const c = clip.composition;
  if (!c?.segments.length) return null;
  const i = segmentIndexAt(c, t);
  const seg = c.segments[i];
  const prev = i > 0 ? c.segments[i - 1] : null;
  const since = t - seg.start;
  const fading = GLIDING && prev !== null && fadesIn(c, i) && since >= 0 && since < TRANSITION_SECONDS;
  let weight: number;
  let share: number;
  if (isCamMode(seg.mode)) {
    weight = fading && !(prev && isCamMode(prev.mode)) ? smoothstep(since / TRANSITION_SECONDS) : 1;
    share = camBand(seg).height;
  } else {
    if (!fading || !prev || !isCamMode(prev.mode)) return null;
    weight = 1 - smoothstep(since / TRANSITION_SECONDS);
    share = camBand(prev).height;
  }
  if (weight <= 0) return null;
  const shown = isCamMode(seg.mode) ? seg : prev;
  const inCam = Math.min(1, Math.max(0, shown?.camFaceBottom ?? c.camFaceBottom ?? CAM_FACE_BOTTOM_DEFAULT));
  return { weight, sep: share, faceBottom: share * inCam };
}

// ---------- Nettoyage des mots ----------

export interface DisplayWord {
  text: string;
  start: number;
  end: number;
  /** Une virgule ou un point suivait ce mot : bon endroit pour passer au sous-titre suivant. */
  pause?: boolean;
}

/** « l' », « d' », « qu' », « jusqu' », « aujourd' »… : collés au mot suivant. */
const ELISION = /^(?:[cdjlmnst]|[\p{L}]*qu|aujourd)’$/iu;
/** Ponctuation isolée : rattachée au mot précédent. */
const PUNCTUATION_ONLY = /^[.,;:!?…]+$/;
/** Notes de musique, tirets ou symboles seuls : rien à lire. */
const NOISE = /^[\s♪♫♬#*_~\-–—•·/\\|]*$/;

/**
 * Remet en forme les mots de la transcription pour l'affichage :
 * apostrophes typographiques, élisions et traits d'union recollés (« l’homme », « peut-être »),
 * ponctuation isolée rattachée (« vraiment ? »), guillemets et symboles retirés,
 * virgules et points de fin de mot enlevés (les sous-titres modernes n'en mettent pas ;
 * « ? » et « ! » sont gardés).
 */
export function cleanWords(words: { text: string; start: number; end: number }[]): DisplayWord[] {
  const out: DisplayWord[] = [];
  let glueNext = false;
  for (const raw of words) {
    const text = raw.text
      .normalize("NFC")
      .replace(/[\u0000-\u001f​-‍﻿]/g, "")
      .replace(/['`´]/g, "’")
      .replace(/[«»"“”„]/g, "")
      .replace(/\s+/g, " ")
      .trim();
    const prev = out[out.length - 1];
    if (!text) continue;

    if (PUNCTUATION_ONLY.test(text)) {
      if (prev) {
        const marks = text.replace(/[^?!]/g, "");
        if (marks) prev.text += ` ${marks}`;
        if (/[.,;:…]/.test(text)) prev.pause = true;
        prev.end = Math.max(prev.end, raw.end);
      }
      glueNext = false;
      continue;
    }
    if (NOISE.test(text)) continue;

    // Nombres coupés par la transcription : « 10 » « 000 » → « 10 000 » (espace insécable fine).
    if (prev && /^\d{1,3}(?:\u202f\d{3})*$/.test(prev.text) && /^\d{3}(?:[.,].*)?$/.test(text)) {
      prev.text += `\u202f${text}`;
      prev.end = Math.max(prev.end, raw.end);
    } else if (prev && (glueNext || /^-\p{L}/u.test(text))) {
      prev.text += text;
      prev.end = Math.max(prev.end, raw.end);
    } else {
      out.push({ text, start: raw.start, end: Math.max(raw.start, raw.end) });
    }
    glueNext = ELISION.test(out[out.length - 1].text);
  }

  // Ponctuation de fin de mot : « mot, » → « mot » (pause notée), « !!! » → « ! », « ?? » → « ? ».
  return out
    .map((w) => {
      let text = w.text.replace(/^[.…,;:]+/, "");
      const pause = w.pause || /[.,;:…]+$/.test(text);
      text = text.replace(/[.,;:…]+$/, "").replace(/!{2,}/g, "!").replace(/\?{2,}/g, "?");
      return { ...w, text, pause: pause || undefined };
    })
    .filter((w) => w.text && !NOISE.test(w.text));
}

// ---------- Sous-titres : découpage en « pages » ----------

export interface CaptionPage {
  words: DisplayWord[];
  /** Affichage, en secondes de la vidéo source. */
  start: number;
  end: number;
}

/**
 * Karaoké : 3 mots au plus, qui défilent au rythme de la voix ; viral : 3 mots courts, en grand,
 * sur une ligne le plus souvent (deux lignes quand on parle vite, voir VIRAL_FAST_PAGE) ;
 * classique : la phrase entière.
 */
export const PAGE_LIMITS: Record<SubtitleStyle, { words: number; chars: number }> = {
  karaoke: { words: 3, chars: 18 },
  viral: { words: 3, chars: 14 },
  classic: { words: 8, chars: 40 },
};

/**
 * Viral : une page affichée moins longtemps que ça (secondes) défile trop vite pour être lue ; elle
 * est fusionnée avec la suivante, dans la limite de deux lignes (VIRAL_TWO_LINES).
 */
const VIRAL_FAST_PAGE = 0.75;
const VIRAL_TWO_LINES = { words: 6, chars: 30 };

/** Sous-titre sans minutage mot à mot : on répartit les mots sur sa durée, selon leur longueur. */
function spreadText(cue: SubtitleCue) {
  const texts = cue.text.trim().split(/\s+/).filter(Boolean);
  const total = texts.reduce((n, w) => n + w.length + 1, 0) || 1;
  let at = cue.start;
  return texts.map((text) => {
    const d = ((cue.end - cue.start) * (text.length + 1)) / total;
    const w = { text, start: at, end: at + d };
    at += d;
    return w;
  });
}

const pagesCache = new WeakMap<SubtitleCue, Partial<Record<SubtitleStyle, CaptionPage[]>>>();

/** Pages successives d'un sous-titre (mots nettoyés, minutage). */
export function captionPages(cue: SubtitleCue, style: SubtitleStyle): CaptionPage[] {
  const cached = pagesCache.get(cue)?.[style];
  if (cached) return cached;

  const words = cleanWords(cue.words?.length ? cue.words : spreadText(cue));
  const limit = PAGE_LIMITS[style];
  const groups: DisplayWord[][] = [];
  let current: DisplayWord[] = [];
  const charsOf = (ws: DisplayWord[]) => ws.reduce((n, w) => n + w.text.length + 1, -1);
  for (const word of words) {
    if (current.length && (current.length >= limit.words || charsOf([...current, word]) > limit.chars)) {
      // Un mot-outil final (« de », « la »…) passe à la page suivante s'il y tient avec ce mot ; la
      // page en garde deux (une page d'un seul mot passerait trop vite).
      const carry = current.slice(current.length - trailingLinks(current, 2));
      const fits = carry.length > 0 && carry.length < limit.words && charsOf([...carry, word]) <= limit.chars;
      groups.push(fits ? current.slice(0, -carry.length) : current);
      current = fits ? carry : [];
    }
    current.push(word);
    // Karaoké et viral : on change de page après une virgule, un point, un « ? » ou un « ! ».
    if (style !== "classic" && (word.pause || /[?!]$/.test(word.text))) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length) groups.push(current);

  // Viral, débit rapide : une page qui passerait trop vite absorbe la suivante (deux lignes).
  if (style === "viral") {
    for (let i = 0; i < groups.length - 1; ) {
      const [g, next] = [groups[i], groups[i + 1]];
      const merged = [...g, ...next];
      const chars = merged.reduce((n, w) => n + w.text.length + 1, -1);
      if (next[0].start - g[0].start < VIRAL_FAST_PAGE && merged.length <= VIRAL_TWO_LINES.words && chars <= VIRAL_TWO_LINES.chars) {
        groups.splice(i, 2, merged);
      } else {
        i++;
      }
    }
  }

  // Pages équilibrées : pas de dernière page d'un mot isolé (« a b c | d » → « a b | c d »).
  const last = groups[groups.length - 1];
  const before = groups[groups.length - 2];
  while (last && before && before.length - last.length >= 2 && !before[before.length - 1].pause) {
    // Le mot part avec les mots-outils qui le précèdent (« un mois », jamais « un » seul en fin).
    const k = 1 + trailingLinks(before.slice(0, -1));
    if (before.length - k < last.length + k - 1) break;
    last.unshift(...before.splice(-k));
  }

  const pages = groups.map((g, i) => {
    const start = i === 0 ? Math.min(cue.start, g[0].start) : g[0].start;
    const next = groups[i + 1];
    const end = next ? Math.max(start, next[0].start) : Math.max(start, cue.end);
    return { words: g, start, end };
  });
  pagesCache.set(cue, { ...pagesCache.get(cue), [style]: pages });
  return pages;
}

export interface CaptionFrame {
  page: CaptionPage;
  /** Progression de l'apparition de la page (0 → 1). */
  appear: number;
  /** Opacité (fondu de disparition). */
  alpha: number;
  /**
   * Sortie de la page avant la suivante, dans la même phrase (1 = affichée, 0 = partie).
   * Utilisée par le style viral ; la dernière page d'une phrase disparaît avec `alpha`.
   */
  exit: number;
}

/**
 * Ce qu'il faut afficher à l'instant `t` : la page en cours, son apparition et son opacité.
 * Après la fin d'un sous-titre, il reste affiché le temps d'un court fondu, sauf si le suivant commence.
 */
export function captionFrame(subtitles: Subtitles | undefined, t: number): CaptionFrame | null {
  if (!subtitles) return null;
  let cue = activeCue(subtitles, t);
  let alpha = 1;
  if (!cue) {
    const ended = subtitles.cues.filter((c) => c.end <= t && t - c.end < FADE_OUT);
    const prev = ended[ended.length - 1];
    if (!prev) return null;
    const nextStarted = subtitles.cues.some((c) => c.start > prev.start && c.start <= t);
    if (nextStarted) return null;
    cue = prev;
    alpha = 1 - (t - prev.end) / FADE_OUT;
  }
  const pages = captionPages(cue, subtitles.style);
  if (!pages.length) return null;
  const page = pages.find((p) => t >= p.start && t < p.end) ?? (t < pages[0].start ? pages[0] : pages[pages.length - 1]);
  const last = page === pages[pages.length - 1];
  const exit = last ? 1 : clamp01((page.end - t) / PAGE_EXIT);
  return { page, appear: clamp01((t - page.start) / POP_IN), alpha: clamp01(alpha), exit };
}

export type WordState = "plain" | "past" | "active" | "future";

/**
 * Karaoké : état de chaque mot à l'instant `t` (null = style classique, tout « plain »).
 * Le mot en cours reste allumé jusqu'au début du suivant, pour ne pas clignoter dans les pauses.
 */
export function karaokeStates(words: { start: number; end: number }[], t: number | null): WordState[] {
  if (t === null) return words.map(() => "plain");
  let current = -1;
  words.forEach((w, i) => {
    if (w.start <= t) current = i;
  });
  return words.map((_, i) => (i < current ? "past" : i === current ? "active" : "future"));
}

// ---------- Accroche : mots ----------

/**
 * Mots de l'accroche. Les astérisques (« *ça* ») servaient à colorer un mot : ils sont retirés
 * pour que les accroches déjà saisies ainsi s'affichent proprement.
 */
export function parseHook(text: string): string[] {
  const tokens = text
    .trim()
    .split(/\s+/)
    .map((token) => token.replace(/\*/g, ""))
    .filter(Boolean);
  // Un émoji reste collé au mot qui le précède (jamais seul en début de ligne).
  const out: string[] = [];
  for (const token of tokens) {
    if (out.length && emojiOnly(token)) out[out.length - 1] += ` ${token}`;
    else out.push(token);
  }
  if (out.length > 1 && emojiOnly(out[0])) out.splice(0, 2, `${out[0]} ${out[1]}`);
  return out;
}

// ---------- Dessin ----------

function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.min(r, h / 2, w / 2);
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Mise en page de l'accroche : lignes, taille, et bloc occupé (pixels de l'image). */
export interface HookLayout {
  size: number;
  lines: string[][];
  widths: number[];
  boxH: number;
  space: number;
  /** Centre horizontal du bloc. */
  cx: number;
  /** Bloc occupé par les bandeaux. */
  rect: { x: number; y: number; w: number; h: number };
}

/** Marge que l'accroche garde avec les bords de l'image (part du petit côté). */
const HOOK_EDGE_MARGIN = 0.02;
/**
 * Taille du texte de l'accroche (fraction du petit côté de l'image) et largeur maximale du
 * bandeau (fraction de la largeur). Servent aussi à choisir une accroche qui tient à l'écran
 * (`hookCharBudget`, lib/ai/hooks.ts).
 */
export const HOOK_TEXT_SIZE = 0.066;
export const hookMaxWidth = (W: number, H: number) => W * (W < H ? 0.8 : 0.64);

/** Lignes et taille du bloc de l'accroche, à `scale` fois la taille normale du texte (le texte rapetisse aussi s'il ne tient pas). */
function measureHook(ctx: Ctx, W: number, H: number, words: string[], family: string, scale: number) {
  const maxW = hookMaxWidth(W, H);
  // Taille réduite si besoin : 4 lignes au plus, aucun mot plus large que le bandeau.
  let size = Math.min(W, H) * HOOK_TEXT_SIZE * scale;
  let lines: string[][] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    ctx.font = fontOf(size, family);
    const measure = (s: string) => ctx.measureText(s).width;
    lines = balancedLines(words, maxW, measure);
    const widest = Math.max(...words.map(measure));
    if (lines.length <= 4 && widest <= maxW) break;
    size *= 0.9;
  }
  ctx.font = fontOf(size, family);
  const space = ctx.measureText(" ").width;
  const boxH = size * 1.4;
  const widths = lines.map((l) => l.reduce((s, w, j) => s + ctx.measureText(w).width + (j ? space : 0), 0));
  return { size, lines, widths, space, boxH, total: lines.length * boxH, blockW: Math.max(...widths) + size * 0.55 * 2 };
}

/** Zone des sous-titres (fractions de l'image), pour que l'accroche automatique les évite. */
function captionZone(subtitles: Subtitles | undefined, W: number, H: number): Rect | null {
  if (!subtitles?.cues.length) return null;
  const size = Math.min(W, H) * CAPTION_SIZE[subtitles.style];
  const text = (subtitles.style === "classic" ? 2 : 1) * size * 1.22;
  const room = subtitles.style === "viral" ? size * EMOJI_ROOM : 0;
  const cy = captionCenterY(subtitles, W, H);
  return { x: 0.08, y: (cy - text / 2 - room) / H, w: 0.84, h: (text + room) / H };
}

/** Place automatique déjà calculée, par clip (le calcul parcourt tout l'affichage : une fois, pas à chaque image). */
const placementCache = new WeakMap<Clip, Map<string, HookPlacement>>();

function autoPlacement(ctx: Ctx, W: number, H: number, clip: Clip, words: string[], family: string, edge: number): HookPlacement {
  const key = `${W}x${H}|${family}|${words.join(" ")}`;
  const cached = placementCache.get(clip)?.get(key);
  if (cached) return cached;
  const block = (scale: number) => {
    const b = measureHook(ctx, W, H, words, family, scale);
    return { w: b.blockW / W, h: b.total / H };
  };
  const placed = autoHookPlacement(clip, W, H, block, captionZone(clip.subtitles, W, H), edge);
  if (!placementCache.has(clip)) placementCache.set(clip, new Map());
  placementCache.get(clip)!.set(key, placed);
  return placed;
}

/**
 * Accroche automatique masquée parce qu'aucune place fixe ne convient à tout le clip (cadrages
 * trop différents) : `place` est la moins mauvaise, pour l'afficher quand même à la main.
 * null : rien de masqué (pas d'accroche, place choisie à la souris, ou place automatique trouvée).
 */
export function hiddenAutoHook(ctx: Ctx, W: number, H: number, clip: Clip, family: string): { place: { x: number; y: number } } | null {
  const words = clip.hook ? parseHook(clip.hook.text) : [];
  if (!clip.hook || !words.length || clip.hook.place) return null;
  const auto = autoPlacement(ctx, W, H, clip, words, family, (Math.min(W, H) * HOOK_EDGE_MARGIN) / H);
  return auto.stable ? null : { place: { x: 0.5, y: auto.cy } };
}

/**
 * Mise en page de l'accroche sur une image W × H : même calcul pour le dessin (aperçu, export)
 * et pour la saisie à la souris dans l'aperçu.
 * - position choisie à la souris (`hook.place`) : le bloc y est centré, texte à sa taille normale ;
 * - sinon automatique (`autoHookPlacement`, d'après tout l'affichage de `clip`) : sur la jonction
 *   en Gameplay / Screen Share, sinon hauteur et taille du texte qui évitent visages, action et
 *   sous-titres ; TOUJOURS la même place pendant tout le clip. null (rien à dessiner) si aucune
 *   place fixe ne convient (`hiddenAutoHook`).
 * Le bloc reste toujours entièrement dans l'image.
 */
export function layoutHook(ctx: Ctx, W: number, H: number, hook: Hook, family: string, clip: Clip | null): HookLayout | null {
  const words = parseHook(hook.text);
  if (!words.length) return null;
  const m = Math.min(W, H) * HOOK_EDGE_MARGIN;
  const auto = hook.place || !clip ? null : autoPlacement(ctx, W, H, clip, words, family, m / H);
  if (auto && !auto.stable) return null;
  const { size, lines, widths, space, boxH, total, blockW } = measureHook(ctx, W, H, words, family, auto?.scale ?? 1);
  const fit = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  const cx = fit(hook.place ? hook.place.x * W : W / 2, blockW / 2 + m, W - blockW / 2 - m);
  const cy = hook.place ? hook.place.y * H : auto ? auto.cy * H : H * hookUsualTop(W, H) + total / 2;
  const top = fit(cy - total / 2, m, H - total - m);
  return { size, lines, widths, boxH, space, cx, rect: { x: cx - blockW / 2, y: top, w: blockW, h: total } };
}

/** Accroche : bandeau blanc arrondi (une ligne par bandeau, lignes jointes), texte noir. */
function drawHook(ctx: Ctx, W: number, H: number, hook: Hook, alpha: number, family: string, clip: Clip, box: string = STYLE.hookBox) {
  const layout = layoutHook(ctx, W, H, hook, family, clip);
  if (!layout) return;
  const { size, lines, widths, boxH, space, cx, rect } = layout;
  const padX = size * 0.55;
  const top = rect.y;

  ctx.save();
  ctx.globalAlpha = alpha;

  // Bandeaux : un seul tracé, pour une ombre unique et des lignes qui se rejoignent sans trait.
  ctx.beginPath();
  lines.forEach((_, i) => {
    const w = widths[i] + padX * 2;
    roundRectPath(ctx, cx - w / 2, top + i * boxH - (i ? size * 0.02 : 0), w, boxH + (i ? size * 0.02 : 0), size * 0.32);
  });
  ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
  ctx.shadowBlur = size * 0.5;
  ctx.shadowOffsetY = size * 0.1;
  ctx.fillStyle = box;
  ctx.fill();
  ctx.shadowColor = "transparent";

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => {
    const y = top + i * boxH + boxH / 2 + size * 0.03;
    let x = cx - widths[i] / 2;
    ctx.fillStyle = box === STYLE.hookBox ? STYLE.hookText : textOn(box);
    for (const word of line) {
      ctx.fillText(word, x, y);
      x += ctx.measureText(word).width + space;
    }
  });
  ctx.restore();
}

/** Bloc de l'accroche affichée à l'instant `t` (pixels d'une image W × H), ou null si elle n'est pas visible. */
export function hookRectAt(ctx: Ctx, W: number, H: number, clip: Clip, t: number, family: string) {
  if (!clip.hook || hookOpacity(clip.hook, clip.start, clip.end, t) <= 0) return null;
  return layoutHook(ctx, W, H, clip.hook, family, clip)?.rect ?? null;
}

// ---------- Repères pour placer l'accroche à la souris ----------

/** Repère d'alignement : une ligne (pixels) sur laquelle le bord ou le centre du bloc s'aimante. */
export interface HookGuide {
  /** Position de la ligne : x pour un repère vertical, y pour un repère horizontal. */
  at: number;
  /** Partie du bloc alignée : début (gauche / haut), centre ou fin (droite / bas). */
  anchor: "start" | "center" | "end";
  /** Nom affiché pendant l'alignement (repères de l'écran partagé, sous-titres). */
  label?: string;
}

/** Marge de sécurité horizontale (interface de TikTok, Reels, Shorts sur les côtés). */
const SAFE_SIDE = 0.06;

/**
 * Repères disponibles à l'instant `t` pour une image W × H :
 * - verticaux : centre de l'image, marges de sécurité gauche et droite ;
 * - horizontaux : centre, haut habituel ; en écran partagé, la jonction webcam / écran (bloc
 *   centré dessus, ou juste en dessous) et le bas du visage du streamer ; au-dessus des sous-titres.
 */
export function hookGuides(clip: Clip, t: number, W: number, H: number): { x: HookGuide[]; y: HookGuide[] } {
  const x: HookGuide[] = [
    { at: W / 2, anchor: "center" },
    { at: W * SAFE_SIDE, anchor: "start", label: ui.guides.margin },
    { at: W * (1 - SAFE_SIDE), anchor: "end", label: ui.guides.margin },
  ];
  const y: HookGuide[] = [
    { at: H / 2, anchor: "center" },
    { at: H * hookUsualTop(W, H), anchor: "start", label: ui.guides.top },
  ];
  const split = splitHookLayout(clip, t);
  if (split && split.weight >= 1) {
    y.push({ at: split.sep * H, anchor: "center", label: ui.guides.webcamJoin });
    y.push({ at: split.sep * H, anchor: "start", label: ui.guides.belowWebcam });
    const face = (split.faceBottom + HOOK_FACE_GAP) * H;
    if (Math.abs(face - split.sep * H) > H * 0.01) y.push({ at: face, anchor: "start", label: ui.guides.belowFace });
  }
  if (clip.subtitles?.cues.length) {
    // Sous-titres : centrés sur leur position (habituelle ou choisie), deux lignes au plus.
    const unit = Math.min(W, H);
    const lineH = unit * CAPTION_SIZE[clip.subtitles.style] * 1.22;
    y.push({ at: captionCenterY(clip.subtitles, W, H) - lineH - unit * 0.02, anchor: "end", label: ui.guides.aboveCaptions });
  }
  return { x, y };
}

/** Bas de la zone sûre : en dessous, l'interface de TikTok, Reels et Shorts (légende, boutons) cache l'image. */
const SAFE_BOTTOM = 0.8;

/**
 * Repères pour placer les sous-titres à la souris (mêmes règles que l'accroche) :
 * - verticaux : centre de l'image, marges de sécurité ;
 * - horizontaux : centre, position habituelle, limite basse de la zone sûre, sous l'accroche
 *   (si elle est affichée : `hookRect`) ; en écran partagé, la jonction webcam / écran.
 */
export function subtitleGuides(
  clip: Clip,
  t: number,
  W: number,
  H: number,
  hookRect: { y: number; h: number } | null,
): { x: HookGuide[]; y: HookGuide[] } {
  const unit = Math.min(W, H);
  const x: HookGuide[] = [
    { at: W / 2, anchor: "center" },
    { at: W * SAFE_SIDE, anchor: "start", label: ui.guides.margin },
    { at: W * (1 - SAFE_SIDE), anchor: "end", label: ui.guides.margin },
  ];
  const y: HookGuide[] = [
    { at: H / 2, anchor: "center" },
    { at: H * captionDefaultY(W, H), anchor: "center", label: ui.guides.usual },
  ];
  if (W < H) y.push({ at: H * SAFE_BOTTOM, anchor: "end", label: ui.guides.safeBottom });
  if (hookRect) y.push({ at: hookRect.y + hookRect.h + unit * 0.02, anchor: "start", label: ui.guides.belowHook });
  const split = splitHookLayout(clip, t);
  if (split && split.weight >= 1) y.push({ at: split.sep * H, anchor: "center", label: ui.guides.webcamJoin });
  return { x, y };
}

/**
 * Aimantation : le bloc `rect` est recalé sur le repère le plus proche de chaque axe, s'il est à
 * moins de `threshold` pixels. Renvoie le décalage à appliquer et les repères retenus.
 */
export function snapHook(
  rect: { x: number; y: number; w: number; h: number },
  guides: { x: HookGuide[]; y: HookGuide[] },
  threshold: number,
): { dx: number; dy: number; x: HookGuide | null; y: HookGuide | null } {
  const pick = (list: HookGuide[], start: number, size: number) => {
    let best: HookGuide | null = null;
    let delta = 0;
    for (const g of list) {
      const p = g.anchor === "start" ? start : g.anchor === "center" ? start + size / 2 : start + size;
      const d = g.at - p;
      if (Math.abs(d) <= threshold && (!best || Math.abs(d) < Math.abs(delta))) {
        best = g;
        delta = d;
      }
    }
    return { guide: best, delta };
  };
  const sx = pick(guides.x, rect.x, rect.w);
  const sy = pick(guides.y, rect.y, rect.h);
  return { dx: sx.delta, dy: sy.delta, x: sx.guide, y: sy.guide };
}

/** Hauteur habituelle du centre des sous-titres (fraction de la hauteur). */
const captionDefaultY = (W: number, H: number) => (W < H ? 0.7 : 0.8);
/** Centre vertical des sous-titres (pixels) : position choisie à la souris, sinon habituelle. */
const captionCenterY = (subtitles: Subtitles, W: number, H: number) => (subtitles.place?.y ?? captionDefaultY(W, H)) * H;

interface CaptionLayout {
  size: number;
  /** Index des mots de chaque ligne. */
  lines: number[][];
  lineH: number;
  space: number;
  /** Centre du bloc (pixels). */
  cx: number;
  cy: number;
  /** Bloc occupé par le texte et son contour. */
  rect: { x: number; y: number; w: number; h: number };
}

/** Place réservée au-dessus du texte pour un émoji (style viral), en part de la taille du texte. */
const EMOJI_ROOM = 1.4;

/**
 * Mise en page d'une page de sous-titres : même calcul pour le dessin (aperçu, export) et pour le
 * déplacement à la souris. Deux lignes au plus ; centrée sur la position choisie (`place`) ou
 * habituelle ; le bloc reste toujours entièrement dans l'image, émoji compris (`emoji` : la page
 * en porte un, au-dessus du texte ; le texte, lui, ne bouge pas).
 */
function layoutCaption(
  ctx: Ctx,
  W: number,
  H: number,
  texts: string[],
  subtitles: Subtitles,
  family: string,
  emoji = false,
): CaptionLayout {
  const { style } = subtitles;
  const unit = Math.min(W, H);
  const maxW = W * (W < H ? 0.8 : 0.7);

  // Taille réduite si besoin : 2 lignes au plus, aucun mot plus large que la zone.
  let size = unit * CAPTION_SIZE[style];
  let lines: number[][] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    ctx.font = fontOf(size, family);
    const measure = (s: string) => ctx.measureText(s).width;
    let k = 0;
    lines = balancedLines(texts, maxW, measure).map((l) => l.map(() => k++));
    const widest = Math.max(...texts.map(measure));
    if (lines.length <= 2 && widest <= maxW) break;
    size *= 0.9;
  }
  ctx.font = fontOf(size, family);

  const space = ctx.measureText(" ").width * (style === "karaoke" ? 1.2 : style === "viral" ? 1.15 : 1);
  // Viral : majuscules, sans jambages, donc lignes plus serrées (bloc compact).
  const lineH = size * (style === "viral" ? 1.08 : 1.22);
  const widest = Math.max(
    ...lines.map((line) => line.reduce((s, k) => s + ctx.measureText(texts[k]).width, 0) + space * (line.length - 1)),
  );
  // Contour noir et pastille du karaoké débordent un peu du texte.
  const w = widest + size * 0.4;
  const h = lines.length * lineH;
  const room = emoji ? size * EMOJI_ROOM : 0;
  const m = unit * 0.02;
  const fit = (v: number, lo: number, hi: number) => (hi < lo ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));
  const cx = fit((subtitles.place?.x ?? 0.5) * W, w / 2 + m, W - w / 2 - m);
  const cy = fit(captionCenterY(subtitles, W, H), h / 2 + m + room, H - h / 2 - m);
  return { size, lines, lineH, space, cx, cy, rect: { x: cx - w / 2, y: cy - h / 2 - room, w, h: h + room } };
}

/** La page porte-t-elle un émoji (style viral) ? */
const pageHasEmoji = (subtitles: Subtitles, page: CaptionPage) =>
  subtitles.style === "viral" && viralPageMarks(subtitles, page).some((m) => m.emoji);

/**
 * Textes affichés d'une page : en majuscules pour le style viral (à l'affichage seulement : la
 * transcription et le choix des mots forts restent sur le texte d'origine). `toUpperCase` plutôt que
 * la version locale : même rendu dans l'aperçu et dans l'export, quelle que soit la langue du système.
 */
const captionTexts = (style: SubtitleStyle, page: CaptionPage) =>
  page.words.map((w) => (style === "viral" ? w.text.toUpperCase() : w.text));

/** Bloc des sous-titres affichés à l'instant `t` (pixels d'une image W × H), ou null s'il n'y en a pas. */
export function captionRectAt(ctx: Ctx, W: number, H: number, clip: Clip, t: number, family: string) {
  const frame = clip.subtitles ? captionFrame(clip.subtitles, t) : null;
  if (!frame || frame.alpha <= 0 || !clip.subtitles) return null;
  const emoji = pageHasEmoji(clip.subtitles, frame.page);
  return layoutCaption(ctx, W, H, captionTexts(clip.subtitles.style, frame.page), clip.subtitles, family, emoji).rect;
}

/** Couleur du texte posé sur une pastille : noir sur une couleur claire, blanc sinon. */
export function textOn(hex: string): string {
  const lin = (i: number) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  };
  const luminance = 0.2126 * lin(1) + 0.7152 * lin(3) + 0.0722 * lin(5);
  return luminance > 0.5 ? STYLE.hookText : STYLE.text;
}

/**
 * Karaoké : couleur de la pastille du mot prononcé : celle choisie pour le clip, sinon celle du Brand
 * Kit (`fallback`), sinon l'orange de la marque.
 */
export const highlightColor = (subtitles: Pick<Subtitles, "highlight">, fallback?: string | null) =>
  validHexColor(subtitles.highlight) ?? validHexColor(fallback) ?? STYLE.accent;

/** Sous-titres : texte blanc très gras cerné de noir, mot prononcé en pastille (karaoké). */
function drawCaption(ctx: Ctx, W: number, H: number, frame: CaptionFrame, subtitles: Subtitles, t: number, family: string, brandAccent?: string | null) {
  if (subtitles.style === "viral") return drawViralCaption(ctx, W, H, frame, subtitles, t, family);
  const { page } = frame;
  const { style } = subtitles;
  const accent = highlightColor(subtitles, brandAccent);
  const texts = page.words.map((w) => w.text);
  const { size, lines, lineH, space, cx, cy: centerY } = layoutCaption(ctx, W, H, texts, subtitles, family);
  const top = centerY - ((lines.length - 1) * lineH) / 2;

  // Karaoké : mot prononcé et apparition de sa pastille.
  const states = style === "karaoke" ? karaokeStates(page.words, t) : null;
  const active = states ? states.indexOf("active") : -1;
  const wordPop = active >= 0 ? easeOutBack(clamp01((t - page.words[active].start) / WORD_POP)) : 1;

  // Apparition : petit rebond et léger glissement vers le haut ; disparition : fondu.
  const scale = 0.84 + 0.16 * easeOutBack(frame.appear);
  const lift = (1 - easeOutCubic(frame.appear)) * size * 0.22;

  ctx.save();
  ctx.globalAlpha = frame.alpha * clamp01(frame.appear * 2.5);
  ctx.translate(cx, centerY + lift);
  ctx.scale(scale, scale);
  ctx.translate(-cx, -centerY);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  const placed = lines.flatMap((line, i) => {
    const widths = line.map((k) => ctx.measureText(texts[k]).width);
    const lineWidth = widths.reduce((s, w) => s + w, 0) + space * (line.length - 1);
    let x = cx - lineWidth / 2;
    const y = top + i * lineH + size * 0.03;
    return line.map((k, j) => {
      const p = { k, x, y, w: widths[j] };
      x += widths[j] + space;
      return p;
    });
  });

  // 1. Pastille du mot prononcé (sous le texte).
  const boxed = placed.find((p) => p.k === active);
  if (boxed) {
    const s = 0.86 + 0.14 * wordPop;
    const bw = (boxed.w + size * 0.3) * s;
    const bh = size * 1.18 * s;
    ctx.save();
    ctx.shadowColor = STYLE.shadow;
    ctx.shadowBlur = size * 0.3;
    ctx.shadowOffsetY = size * 0.06;
    ctx.beginPath();
    roundRectPath(ctx, boxed.x + boxed.w / 2 - bw / 2, boxed.y - size * 0.03 - bh / 2, bw, bh, size * 0.24);
    ctx.fillStyle = accent;
    ctx.fill();
    ctx.restore();
  }

  // 2. Contour noir avec ombre portée douce, 3. texte.
  ctx.lineWidth = size * 0.19;
  ctx.strokeStyle = STYLE.outline;
  ctx.shadowColor = STYLE.shadow;
  ctx.shadowBlur = size * 0.28;
  ctx.shadowOffsetY = size * 0.07;
  for (const p of placed) if (p.k !== active) ctx.strokeText(texts[p.k], p.x, p.y);
  ctx.shadowColor = "transparent";
  const onAccent = textOn(accent);
  for (const p of placed) {
    ctx.fillStyle = p.k === active ? onAccent : STYLE.text;
    ctx.fillText(texts[p.k], p.x, p.y);
  }
  ctx.restore();
}

/** « #rrggbb » → « rgba(r, g, b, a) ». */
function rgba(hex: string, a: number) {
  const n = (i: number) => parseInt(hex.slice(i, i + 2), 16);
  return `rgba(${n(1)}, ${n(3)}, ${n(5)}, ${a})`;
}

/**
 * Lueur des mots viraux (façon néon des vidéos « recap ») : [opacité, flou en part de la taille du
 * texte] de chaque passe, un cœur vif puis un large halo. Même éclat pour les mots blancs et colorés.
 */
const VIRAL_GLOW = [
  [1, 0.2],
  [0.9, 0.7],
] as const;

/**
 * Sous-titres viraux, mot par mot :
 * - chaque mot apparaît quand il est prononcé (rebond et petite montée), puis reste jusqu'à la
 *   page suivante ; le mot en cours est un peu plus grand ;
 * - léger flottement (chaque mot à son rythme), couleurs pleines et lueur néon de la couleur du
 *   mot (VIRAL_GLOW, même éclat pour les mots blancs), voile et ombre sombres pour rester lisible ;
 * - couleur selon le sens et émoji au-dessus d'un mot fort, une fois par page au plus (viral.ts) ;
 * - la page s'efface (rétrécit, fondu) juste avant la suivante.
 * Les mots ont leur place définitive dès le début de la page : rien ne bouge quand un mot arrive.
 */
function drawViralCaption(ctx: Ctx, W: number, H: number, frame: CaptionFrame, subtitles: Subtitles, t: number, family: string) {
  const { page } = frame;
  const alpha = frame.alpha * frame.exit;
  if (alpha <= 0) return;
  const texts = captionTexts("viral", page);
  const marks = viralPageMarks(subtitles, page);
  const hasEmoji = marks.some((m) => m.emoji);
  const { size, lines, lineH, space, cx, cy } = layoutCaption(ctx, W, H, texts, subtitles, family, hasEmoji);
  const top = cy - ((lines.length - 1) * lineH) / 2;
  const unit = Math.min(W, H);

  ctx.save();
  // Sortie de page : léger rétrécissement vers le haut.
  const exitScale = 0.9 + 0.1 * easeOutCubic(frame.exit);
  ctx.translate(cx, cy - (1 - frame.exit) * size * 0.12);
  ctx.scale(exitScale, exitScale);
  ctx.translate(-cx, -cy);
  ctx.font = fontOf(size, family);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  const placed = lines.flatMap((line, i) => {
    const widths = line.map((k) => ctx.measureText(texts[k]).width);
    const lineWidth = widths.reduce((s, w) => s + w, 0) + space * (line.length - 1);
    let x = cx - lineWidth / 2;
    const y = top + i * lineH + size * 0.03;
    return line.map((k, j) => {
      const p = { k, x, y, w: widths[j] };
      x += widths[j] + space;
      return p;
    });
  });

  for (const p of placed) {
    const word = page.words[p.k];
    const since = t - (word.start - VIRAL_LEAD);
    if (since < 0) continue;
    const pop = clamp01(since / VIRAL_WORD_IN);
    const next = page.words[p.k + 1];
    // Mot en cours : un peu plus grand, jusqu'au mot suivant (puis retour en douceur).
    const current = !next || t < next.start - VIRAL_LEAD ? 1 : clamp01(1 - (t - (next.start - VIRAL_LEAD)) / VIRAL_SETTLE);
    const scale = (0.55 + 0.45 * easeOutBack(pop)) * (1 + 0.07 * current * pop);
    const float = Math.sin(t * FLOAT_SPEED + p.k * 1.3) * size * FLOAT_AMPLITUDE;
    const rise = (1 - easeOutCubic(pop)) * size * 0.28;
    const tone = marks[p.k]?.tone;
    const color = tone ? TONE_COLORS[tone] : STYLE.text;
    const y = p.y + float + rise;
    const ox = p.x + p.w / 2;

    ctx.save();
    ctx.globalAlpha = alpha * clamp01(pop * 2.5);
    ctx.translate(ox, y);
    ctx.scale(scale, scale);
    ctx.translate(-ox, -y);
    const text = texts[p.k];
    // Couleur pleine, sans contour. 1. Voile sombre centré, flou (le halo reste visible sur fond
    // clair), 2. lueur de la couleur du mot (un peu plus forte sur le mot en cours), 3. ombre sombre
    // serrée par-dessus le halo, collée aux lettres (un mot blanc ne se fond ni dans un fond blanc ni
    // dans sa propre lueur), 4. texte net.
    ctx.fillStyle = color;
    ctx.shadowOffsetY = 0;
    ctx.shadowColor = "rgba(0, 0, 0, 0.8)";
    ctx.shadowBlur = size * 0.3;
    ctx.fillText(text, p.x, y);
    ctx.fillText(text, p.x, y);
    for (const [a, blur] of VIRAL_GLOW) {
      ctx.shadowColor = rgba(color, Math.min(1, a * (0.9 + 0.1 * current)));
      ctx.shadowBlur = size * blur;
      ctx.fillText(text, p.x, y);
    }
    ctx.shadowColor = "rgba(0, 0, 0, 0.75)";
    ctx.shadowBlur = size * 0.1;
    ctx.shadowOffsetY = size * 0.04;
    ctx.fillText(text, p.x, y);
    ctx.fillText(text, p.x, y);
    ctx.shadowColor = "transparent";
    ctx.shadowOffsetY = 0;
    ctx.fillText(text, p.x, y);
    ctx.restore();
  }

  // Émoji au-dessus du mot fort : arrive avec le mot (rebond et petite rotation), puis flotte.
  for (const p of placed) {
    const emoji = marks[p.k]?.emoji;
    if (!emoji) continue;
    const since = t - (page.words[p.k].start - VIRAL_LEAD);
    if (since < 0) continue;
    const pop = clamp01(since / EMOJI_IN);
    const esize = size * 1.25;
    const m = unit * 0.02;
    const ex = Math.min(W - esize / 2 - m, Math.max(esize / 2 + m, p.x + p.w / 2));
    const ey = top - size * 0.5 - esize * 0.55 + Math.sin(t * FLOAT_SPEED + p.k * 1.3 + 0.9) * size * 0.04;
    const rot = (1 - easeOutCubic(pop)) * -0.35 + Math.sin(t * 1.7 + p.k) * 0.04;
    ctx.save();
    ctx.globalAlpha = alpha * clamp01(pop * 3);
    ctx.translate(ex, ey);
    ctx.rotate(rot);
    ctx.scale(easeOutBack(pop), easeOutBack(pop));
    // Polices d'émojis en premier : sinon une police de texte peut dessiner l'émoji en gris.
    ctx.font = `${esize}px ${EMOJI_FONTS}, ${familyOf(family)}`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    // Couleur pleine : Chrome applique la transparence de la couleur de remplissage aux émojis.
    ctx.fillStyle = "#000000";
    ctx.shadowColor = "rgba(0, 0, 0, 0.35)";
    ctx.shadowBlur = esize * 0.25;
    ctx.shadowOffsetY = esize * 0.06;
    ctx.fillText(emoji, 0, 0);
    ctx.restore();
  }
  ctx.restore();
}

/**
 * Dessine le logo du Brand Kit (s'il y en a un), puis l'accroche et les sous-titres du clip à l'instant
 * `t`, sur une image de W × H pixels. Même fonction pour l'aperçu et l'export.
 */
export function drawOverlays(ctx: Ctx, W: number, H: number, clip: Clip, t: number, family: string, brand?: BrandOverlay | null) {
  if (brand?.mark) drawBrandMark(ctx, W, H, brand.mark);
  if (brand?.watermark) drawWatermark(ctx, W, H, brand.watermark, family);
  const alpha = hookOpacity(clip.hook, clip.start, clip.end, t);
  if (alpha > 0 && clip.hook) drawHook(ctx, W, H, clip.hook, alpha, family, clip, validHexColor(brand?.hookBox) ?? STYLE.hookBox);
  const frame = clip.subtitles ? captionFrame(clip.subtitles, t) : null;
  if (frame && clip.subtitles && frame.alpha > 0) drawCaption(ctx, W, H, frame, clip.subtitles, t, family, brand?.accent);
}

/** Taille du filigrane, en part du petit côté de l'image ; distance au bas de l'image. */
const WATERMARK_SIZE = 0.034;
const WATERMARK_BOTTOM = 0.06;

/** Filigrane (Brand Kit) : texte discret, semi-transparent, en bas au centre, toujours au même endroit. */
export function drawWatermark(ctx: Ctx, W: number, H: number, text: string, family: string) {
  const unit = Math.min(W, H);
  let size = unit * WATERMARK_SIZE;
  ctx.save();
  ctx.font = fontOf(size, family);
  // Jamais plus large que 80 % de l'image.
  const width = ctx.measureText(text).width;
  if (width > W * 0.8) {
    size *= (W * 0.8) / width;
    ctx.font = fontOf(size, family);
  }
  ctx.textAlign = "center";
  ctx.textBaseline = "alphabetic";
  ctx.globalAlpha = 0.55;
  ctx.shadowColor = "rgba(0, 0, 0, 0.6)";
  ctx.shadowBlur = size * 0.35;
  ctx.shadowOffsetY = size * 0.06;
  ctx.fillStyle = STYLE.text;
  ctx.fillText(text, W / 2, H - unit * WATERMARK_BOTTOM);
  ctx.restore();
}

/**
 * Police à dessiner (« face ») : une liste de polices CSS, avec sa graisse quand ce n'est pas 800
 * (polices d'affichage du Brand Kit, à une seule graisse). Préparée par loadOverlayFont.
 */
const FACE_SEP = "\u0001";
export function fontOf(size: number, face: string): string {
  const i = face.indexOf(FACE_SEP);
  return i < 0 ? `800 ${size}px ${face}` : `${face.slice(0, i)} ${size}px ${face.slice(i + 1)}`;
}
const familyOf = (face: string) => face.slice(face.indexOf(FACE_SEP) + 1);

/**
 * Police des sous-titres et de l'accroche, chargée avant de dessiner : TikTok Sans, ou celle du Brand
 * Kit (`brandFont`, devant les autres : un caractère qui lui manque est pris dans les suivantes).
 */
export async function loadOverlayFont(brandFont?: BrandFont | null): Promise<string> {
  const css = getComputedStyle(document.documentElement);
  const captions = css.getPropertyValue("--font-captions").trim();
  const app = css.getPropertyValue("--font-jakarta").trim();
  // Polices d'émojis en dernier : couleur sur tous les systèmes (accroches avec émojis).
  const family = [captions, app, "system-ui", "sans-serif", '"Apple Color Emoji"', '"Segoe UI Emoji"', '"Noto Color Emoji"']
    .filter(Boolean)
    .join(", ");
  const brand = brandFont && brandFont.id !== "tiktok" ? css.getPropertyValue(brandFont.cssVar).trim() : "";
  const chosen = brand ? `${brand}, ${family}` : family;
  const weight = brand ? brandFont!.weight : 800;
  try {
    await document.fonts.load(`${weight} 40px ${chosen}`);
  } catch {
    /* police indisponible : le navigateur utilisera la police de secours */
  }
  return weight === 800 ? chosen : `${weight}${FACE_SEP}${chosen}`;
}
