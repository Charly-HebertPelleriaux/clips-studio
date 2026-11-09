/**
 * Dessin des éléments ajoutés à l'image : texte d'accroche et sous-titres.
 *
 * La même fonction sert à l'aperçu du studio et à l'export : ce que l'on voit est ce que l'on obtient.
 * Les tailles sont proportionnelles au petit côté de l'image, donc identiques en 720p, en 1080p
 * et dans l'aperçu. Les fonctions de mise en page sont « pures » (tests/overlays.test.ts).
 *
 * Style inspiré des codes actuels de TikTok :
 * - sous-titres en TikTok Sans très gras, blanc cerné de noir avec une ombre douce ;
 *   un mot important par sous-titre en jaune ; en karaoké, le mot prononcé dans une pastille orange
 *   et des sous-titres courts (3 mots au plus) qui défilent au rythme de la voix ;
 * - apparition « pop » (léger rebond) et disparition en fondu ;
 * - accroche façon texte TikTok : bandeau blanc arrondi, texte noir, mot clé dans une pastille orange.
 * Les mots mal découpés par la transcription (« l' homme », « peut -être », ponctuation isolée…)
 * sont recollés à l'affichage, sans modifier la transcription enregistrée.
 */
import type { Clip, Hook, SubtitleCue, Subtitles } from "../edit-plan";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const STYLE = {
  text: "#ffffff",
  outline: "#000000",
  shadow: "rgba(0, 0, 0, 0.55)",
  /** Mot important d'un sous-titre. */
  keyword: "#ffd60a",
  /** Pastille du mot prononcé (karaoké) et du mot clé de l'accroche : l'orange de la marque. */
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
      lines.push(line);
      line = [word];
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

// ---------- Mots importants ----------

/** Mots trop courants pour être mis en valeur (français et anglais, sans accents). */
const STOP_WORDS = new Set(
  (
    "alors aussi autre autres avant avec avoir avait avaient bien cela celle celles celui cependant cest chez " +
    "chose choses comme comment dans depuis deja donc dont elle elles encore enfin entre etaient etait etre " +
    "faire fait faut genre ici jamais juste leur leurs mais meme moins notre nous parce pendant peut peux " +
    "plus pour pourquoi puis quand quel quelle quelque quelques quoi sans sera sont sous suis tous tout toute " +
    "toutes tres trop vais vers veut veux voila votre vous vraiment ouais apres aller allez " +
    "about after also because been before being could does doing done from going have just know like " +
    "maybe more much really should some that their them then there these they thing things think this " +
    "those very want what when where which while will with would yeah your youre okay"
  ).split(" "),
);

const bare = (word: string) =>
  word
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/^(?:[cdjlmnst]|[a-z]*qu)’/, "")
    .replace(/[^a-z0-9%€$]/g, "");

/** Intérêt d'un mot pour la mise en valeur (0 = aucun). Les chiffres passent en premier. */
export function keywordScore(word: string): number {
  const b = bare(word);
  if (!b) return 0;
  if (/\d/.test(b)) return 20;
  if (b.length < 4 || STOP_WORDS.has(b)) return 0;
  let score = b.length;
  if (/!$/.test(word)) score += 3;
  if (word.length >= 3 && /\p{L}/u.test(word) && word === word.toUpperCase()) score += 4;
  return score;
}

/** Mot le plus important d'un groupe (−1 si aucun ne mérite d'être mis en valeur). */
export function keywordIndex(words: string[], minScore = 7): number {
  let best = -1;
  let bestScore = minScore - 1;
  words.forEach((w, i) => {
    const s = keywordScore(w);
    if (s > bestScore) {
      best = i;
      bestScore = s;
    }
  });
  return best;
}

// ---------- Sous-titres : découpage en « pages » ----------

export interface CaptionPage {
  words: DisplayWord[];
  /** Affichage, en secondes de la vidéo source. */
  start: number;
  end: number;
  /** Mot mis en valeur (−1 : aucun). */
  keyword: number;
}

/** Karaoké : 3 mots au plus, qui défilent au rythme de la voix ; classique : la phrase entière. */
export const PAGE_LIMITS: Record<Subtitles["style"], { words: number; chars: number }> = {
  karaoke: { words: 3, chars: 18 },
  classic: { words: 8, chars: 40 },
};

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

const pagesCache = new WeakMap<SubtitleCue, Partial<Record<Subtitles["style"], CaptionPage[]>>>();

/** Pages successives d'un sous-titre (mots nettoyés, minutage, mot clé). */
export function captionPages(cue: SubtitleCue, style: Subtitles["style"]): CaptionPage[] {
  const cached = pagesCache.get(cue)?.[style];
  if (cached) return cached;

  const words = cleanWords(cue.words?.length ? cue.words : spreadText(cue));
  const limit = PAGE_LIMITS[style];
  const groups: DisplayWord[][] = [];
  let current: DisplayWord[] = [];
  for (const word of words) {
    const chars = current.reduce((n, w) => n + w.text.length + 1, 0) + word.text.length;
    if (current.length && (current.length >= limit.words || chars > limit.chars)) {
      groups.push(current);
      current = [];
    }
    current.push(word);
    // Karaoké : on change de page après une virgule, un point, un « ? » ou un « ! ».
    if (style === "karaoke" && (word.pause || /[?!]$/.test(word.text))) {
      groups.push(current);
      current = [];
    }
  }
  if (current.length) groups.push(current);

  // Pages équilibrées : pas de dernière page d'un mot isolé (« a b c | d » → « a b | c d »).
  const last = groups[groups.length - 1];
  const before = groups[groups.length - 2];
  while (last && before && before.length - last.length >= 2 && !before[before.length - 1].pause) {
    last.unshift(before.pop()!);
  }

  const pages = groups.map((g, i) => {
    const start = i === 0 ? Math.min(cue.start, g[0].start) : g[0].start;
    const next = groups[i + 1];
    const end = next ? Math.max(start, next[0].start) : Math.max(start, cue.end);
    return { words: g, start, end, keyword: keywordIndex(g.map((w) => w.text)) };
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
  return { page, appear: clamp01((t - page.start) / POP_IN), alpha: clamp01(alpha) };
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

// ---------- Accroche : mots clés ----------

export interface HookWord {
  text: string;
  strong: boolean;
}

/**
 * Mots de l'accroche et mise en valeur : les mots entourés d'astérisques (« *ça* ») sont mis
 * en valeur ; sans astérisque, le mot le plus fort est choisi automatiquement.
 */
export function parseHook(text: string): HookWord[] {
  const manual = /\*[^*\s][^*]*\*/.test(text);
  const words: HookWord[] = [];
  let strong = false;
  for (const token of text.trim().split(/\s+/).filter(Boolean)) {
    const opens = token.startsWith("*");
    const closes = token.length > 1 && token.endsWith("*");
    if (manual && opens) strong = true;
    const clean = token.replace(/\*/g, "");
    if (clean) words.push({ text: clean, strong: manual && strong });
    if (manual && closes) strong = false;
  }
  if (!manual) {
    const i = keywordIndex(words.map((w) => w.text));
    if (i >= 0) words[i].strong = true;
  }
  return words;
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

/** Accroche : bandeau blanc arrondi (une ligne par bandeau, lignes jointes), texte noir, mot clé en pastille. */
function drawHook(ctx: Ctx, W: number, H: number, hook: Hook, alpha: number, family: string) {
  const unit = Math.min(W, H);
  const words = parseHook(hook.text);
  if (!words.length) return;
  const maxW = W * (W < H ? 0.8 : 0.64);

  // Taille réduite si besoin : 4 lignes au plus, aucun mot plus large que le bandeau.
  let size = unit * 0.066;
  let lines: HookWord[][] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    ctx.font = `800 ${size}px ${family}`;
    const measure = (s: string) => ctx.measureText(s).width;
    const wrapped = balancedLines(words.map((w) => w.text), maxW, measure);
    let k = 0;
    lines = wrapped.map((l) => l.map(() => words[k++]));
    const widest = Math.max(...words.map((w) => measure(w.text)));
    if (lines.length <= 4 && widest <= maxW) break;
    size *= 0.9;
  }
  ctx.font = `800 ${size}px ${family}`;

  const space = ctx.measureText(" ").width;
  const boxH = size * 1.4;
  const padX = size * 0.55;
  const total = lines.length * boxH;
  const top = hook.position === "center" ? (H - total) / 2 : H * (W < H ? 0.12 : 0.08);
  const widths = lines.map((l) => l.reduce((s, w, j) => s + ctx.measureText(w.text).width + (j ? space : 0), 0));

  ctx.save();
  ctx.globalAlpha = alpha;

  // Bandeaux : un seul tracé, pour une ombre unique et des lignes qui se rejoignent sans trait.
  ctx.beginPath();
  lines.forEach((_, i) => {
    const w = widths[i] + padX * 2;
    roundRectPath(ctx, (W - w) / 2, top + i * boxH - (i ? size * 0.02 : 0), w, boxH + (i ? size * 0.02 : 0), size * 0.32);
  });
  ctx.shadowColor = "rgba(0, 0, 0, 0.28)";
  ctx.shadowBlur = size * 0.5;
  ctx.shadowOffsetY = size * 0.1;
  ctx.fillStyle = STYLE.hookBox;
  ctx.fill();
  ctx.shadowColor = "transparent";

  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => {
    const y = top + i * boxH + boxH / 2 + size * 0.03;
    let x = (W - widths[i]) / 2;
    const placed = line.map((word) => {
      const w = ctx.measureText(word.text).width;
      const p = { word, x, w };
      x += w + space;
      return p;
    });
    // Pastilles : une seule pour des mots clés qui se suivent (« 3 erreurs »).
    for (let j = 0; j < placed.length; j++) {
      if (!placed[j].word.strong) continue;
      let k = j;
      while (k + 1 < placed.length && placed[k + 1].word.strong) k++;
      const from = placed[j].x;
      const to = placed[k].x + placed[k].w;
      ctx.beginPath();
      roundRectPath(ctx, from - size * 0.13, y - size * 0.53, to - from + size * 0.26, size * 1.0, size * 0.2);
      ctx.fillStyle = STYLE.accent;
      ctx.fill();
      j = k;
    }
    for (const p of placed) {
      ctx.fillStyle = p.word.strong ? STYLE.text : STYLE.hookText;
      ctx.fillText(p.word.text, p.x, y);
    }
  });
  ctx.restore();
}

/** Sous-titres : texte blanc très gras cerné de noir, mot important en jaune, mot prononcé en pastille (karaoké). */
function drawCaption(ctx: Ctx, W: number, H: number, frame: CaptionFrame, style: Subtitles["style"], t: number, family: string) {
  const { page } = frame;
  const unit = Math.min(W, H);
  const maxW = W * (W < H ? 0.8 : 0.7);
  const texts = page.words.map((w) => w.text);

  // Taille réduite si besoin : 2 lignes au plus, aucun mot plus large que la zone.
  let size = unit * (style === "karaoke" ? 0.084 : 0.068);
  let lines: number[][] = [];
  for (let attempt = 0; attempt < 6; attempt++) {
    ctx.font = `800 ${size}px ${family}`;
    const measure = (s: string) => ctx.measureText(s).width;
    let k = 0;
    lines = balancedLines(texts, maxW, measure).map((l) => l.map(() => k++));
    const widest = Math.max(...texts.map(measure));
    if (lines.length <= 2 && widest <= maxW) break;
    size *= 0.9;
  }
  ctx.font = `800 ${size}px ${family}`;

  const space = ctx.measureText(" ").width * (style === "karaoke" ? 1.2 : 1);
  const lineH = size * 1.22;
  const centerY = H * (W < H ? 0.7 : 0.8);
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
  ctx.translate(W / 2, centerY + lift);
  ctx.scale(scale, scale);
  ctx.translate(-W / 2, -centerY);
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.miterLimit = 2;

  const placed = lines.flatMap((line, i) => {
    const widths = line.map((k) => ctx.measureText(texts[k]).width);
    const lineWidth = widths.reduce((s, w) => s + w, 0) + space * (line.length - 1);
    let x = (W - lineWidth) / 2;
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
    ctx.fillStyle = STYLE.accent;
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
  for (const p of placed) {
    ctx.fillStyle = p.k === active ? STYLE.text : p.k === page.keyword ? STYLE.keyword : STYLE.text;
    ctx.fillText(texts[p.k], p.x, p.y);
  }
  ctx.restore();
}

/** Dessine accroche et sous-titres du clip à l'instant `t` sur une image de W × H pixels. */
export function drawOverlays(ctx: Ctx, W: number, H: number, clip: Clip, t: number, family: string) {
  const alpha = hookOpacity(clip.hook, clip.start, clip.end, t);
  if (alpha > 0 && clip.hook) drawHook(ctx, W, H, clip.hook, alpha, family);
  const frame = clip.subtitles ? captionFrame(clip.subtitles, t) : null;
  if (frame && clip.subtitles && frame.alpha > 0) drawCaption(ctx, W, H, frame, clip.subtitles.style, t, family);
}

/** Police des sous-titres et de l'accroche (TikTok Sans), chargée avant de dessiner. */
export async function loadOverlayFont(): Promise<string> {
  const css = getComputedStyle(document.documentElement);
  const captions = css.getPropertyValue("--font-captions").trim();
  const app = css.getPropertyValue("--font-jakarta").trim();
  const family = [captions, app, "system-ui", "sans-serif"].filter(Boolean).join(", ");
  try {
    await document.fonts.load(`800 40px ${family}`);
  } catch {
    /* police indisponible : le navigateur utilisera la police de secours */
  }
  return family;
}
