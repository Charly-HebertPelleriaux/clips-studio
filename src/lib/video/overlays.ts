/**
 * Dessin des éléments ajoutés à l'image : texte d'accroche et sous-titres.
 *
 * La même fonction sert à l'aperçu du studio et à l'export : ce que l'on voit est ce que l'on obtient.
 * Les tailles sont proportionnelles au petit côté de l'image, donc identiques en 720p, en 1080p
 * et dans l'aperçu. Les fonctions de mise en page sont « pures » (tests/overlays.test.ts).
 */
import type { Clip, Hook, SubtitleCue, Subtitles } from "../edit-plan";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Couleur des mots en cours de lecture (style karaoké) : l'orange de la marque. */
const KARAOKE_COLOR = "#ff5a36";
/** Durée du fondu de disparition de l'accroche, en secondes. */
const HOOK_FADE = 0.25;

// ---------- Mise en page (pure) ----------

/** Coupe un texte en lignes qui tiennent dans `maxWidth` (un mot trop long reste seul sur sa ligne). */
export function wrapText(text: string, maxWidth: number, measure: (s: string) => number): string[] {
  const words = text.trim().split(/\s+/).filter(Boolean);
  const lines: string[] = [];
  let line = "";
  for (const word of words) {
    const candidate = line ? `${line} ${word}` : word;
    if (line && measure(candidate) > maxWidth) {
      lines.push(line);
      line = word;
    } else {
      line = candidate;
    }
  }
  if (line) lines.push(line);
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

// ---------- Dessin ----------

function roundRect(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** Accroche : texte foncé sur des bandeaux blancs arrondis, une ligne par bandeau. */
function drawHook(ctx: Ctx, W: number, H: number, hook: Hook, alpha: number, family: string) {
  const unit = Math.min(W, H);
  const size = unit * 0.058;
  ctx.font = `800 ${size}px ${family}`;
  const lines = wrapText(hook.text, W * 0.8, (s) => ctx.measureText(s).width);
  const lineH = size * 1.42;
  const padX = size * 0.45;
  const total = lines.length * lineH;
  const top = hook.position === "center" ? (H - total) / 2 : H * (W < H ? 0.13 : 0.09);

  ctx.save();
  ctx.globalAlpha = alpha;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  lines.forEach((line, i) => {
    const w = ctx.measureText(line).width + padX * 2;
    const y = top + i * lineH;
    ctx.fillStyle = "#ffffff";
    roundRect(ctx, (W - w) / 2, y, w, lineH * 0.92, size * 0.3);
    ctx.fill();
    ctx.fillStyle = "#121214";
    ctx.fillText(line, W / 2, y + lineH * 0.47);
  });
  ctx.restore();
}

/** Sous-titres : texte blanc cerné de noir, mot en cours en orange en style karaoké. */
function drawCue(ctx: Ctx, W: number, H: number, cue: SubtitleCue, style: Subtitles["style"], t: number, family: string) {
  const unit = Math.min(W, H);
  const size = unit * 0.064;
  ctx.font = `800 ${size}px ${family}`;
  const space = ctx.measureText(" ").width;

  // Mots et leur minutage (sans minutage : tout le sous-titre en blanc).
  const words = cue.words?.length
    ? cue.words.map((w) => ({ text: w.text.trim(), active: style === "karaoke" && t >= w.start && t < w.end }))
    : cue.text.trim().split(/\s+/).map((text) => ({ text, active: false }));

  // Lignes de 2 au maximum, coupées comme wrapText.
  const lines: (typeof words)[] = [];
  let current: typeof words = [];
  let width = 0;
  for (const word of words) {
    const w = ctx.measureText(word.text).width;
    if (current.length && width + space + w > W * 0.84) {
      lines.push(current);
      current = [];
      width = 0;
    }
    width += (current.length ? space : 0) + w;
    current.push(word);
  }
  if (current.length) lines.push(current);

  const lineH = size * 1.25;
  const centerY = H * (W < H ? 0.72 : 0.82);
  const top = centerY - ((lines.length - 1) * lineH) / 2;

  ctx.save();
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  ctx.lineJoin = "round";
  ctx.lineWidth = size * 0.2;
  ctx.strokeStyle = "rgba(0,0,0,0.92)";
  lines.forEach((line, i) => {
    const lineWidth = line.reduce((s, w, j) => s + ctx.measureText(w.text).width + (j ? space : 0), 0);
    let x = (W - lineWidth) / 2;
    const y = top + i * lineH;
    for (const word of line) {
      ctx.strokeText(word.text, x, y);
      ctx.fillStyle = word.active ? KARAOKE_COLOR : "#ffffff";
      ctx.fillText(word.text, x, y);
      x += ctx.measureText(word.text).width + space;
    }
  });
  ctx.restore();
}

/** Dessine accroche et sous-titres du clip à l'instant `t` sur une image de W × H pixels. */
export function drawOverlays(ctx: Ctx, W: number, H: number, clip: Clip, t: number, family: string) {
  const alpha = hookOpacity(clip.hook, clip.start, clip.end, t);
  if (alpha > 0 && clip.hook) drawHook(ctx, W, H, clip.hook, alpha, family);
  const cue = activeCue(clip.subtitles, t);
  if (cue && clip.subtitles) drawCue(ctx, W, H, cue, clip.subtitles.style, t, family);
}

/** Police de l'application (Plus Jakarta Sans), chargée avant de dessiner. */
export async function loadOverlayFont(): Promise<string> {
  const family =
    getComputedStyle(document.documentElement).getPropertyValue("--font-jakarta").trim() ||
    "system-ui, sans-serif";
  try {
    await document.fonts.load(`800 40px ${family}`);
  } catch {
    /* police indisponible : le navigateur utilisera la police de secours */
  }
  return family;
}
