/**
 * Brand Kit, étape 5c : dessin d'un carton d'introduction ou de conclusion (fond de la couleur
 * principale, logo au centre, texte dessous), à l'instant `t` du carton. Même fonction pour l'aperçu
 * de l'onglet Brand Kit et pour l'export (lib/video/export-clip.ts › withCards).
 *
 * Animation : le logo apparaît avec un petit rebond, le texte le suit en glissant un peu vers le haut
 * (CARD_ANIMATION secondes), puis l'image ne bouge plus.
 */
import { balancedLines, fontOf } from "../video/overlays";
import { CARD_ANIMATION, type CardSpec } from "./kit";

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
const easeOutCubic = (x: number) => 1 - (1 - x) ** 3;
const easeOutBack = (x: number) => {
  const c = 1.4;
  return 1 + (c + 1) * (x - 1) ** 3 + c * (x - 1) ** 2;
};

/** Cadre du logo : au plus 55 % de la largeur et 22 % de la hauteur, sans déformation. */
export function cardLogoRect(W: number, H: number, aspect: number, withText: boolean) {
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  let w = W * 0.55;
  let h = w / a;
  if (h > H * 0.22) {
    h = H * 0.22;
    w = h * a;
  }
  const cy = withText ? H * 0.43 : H * 0.5;
  return { x: (W - w) / 2, y: cy - h / 2, w, h };
}

export function drawCard(
  ctx: Ctx,
  W: number,
  H: number,
  card: CardSpec,
  logo: { image: CanvasImageSource; aspect: number } | null,
  t: number,
  face: string,
) {
  const unit = Math.min(W, H);
  const p = clamp01(t / CARD_ANIMATION);
  ctx.save();
  ctx.fillStyle = card.background;
  ctx.fillRect(0, 0, W, H);

  const text = card.text.trim();
  let textTop = H * 0.5;
  if (logo) {
    const r = cardLogoRect(W, H, logo.aspect, Boolean(text));
    const pop = easeOutBack(clamp01(p * 1.4));
    const s = 0.82 + 0.18 * pop;
    ctx.save();
    ctx.globalAlpha = clamp01(p * 2.2);
    ctx.translate(r.x + r.w / 2, r.y + r.h / 2);
    ctx.scale(s, s);
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(logo.image, -r.w / 2, -r.h / 2, r.w, r.h);
    ctx.restore();
    textTop = r.y + r.h + unit * 0.07;
  }

  if (text) {
    let size = unit * 0.085;
    let lines: string[][] = [];
    const maxW = W * 0.8;
    for (let attempt = 0; attempt < 6; attempt++) {
      ctx.font = fontOf(size, face);
      const measure = (s: string) => ctx.measureText(s).width;
      lines = balancedLines(text.split(" "), maxW, measure);
      if (lines.length <= 3 && Math.max(...lines.map((l) => measure(l.join(" ")))) <= maxW) break;
      size *= 0.88;
    }
    const lineH = size * 1.2;
    const top = logo ? textTop : H / 2 - (lines.length * lineH) / 2;
    const q = easeOutCubic(clamp01((p - 0.25) / 0.75));
    ctx.globalAlpha = q;
    ctx.fillStyle = card.color;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    lines.forEach((line, i) => ctx.fillText(line.join(" "), W / 2, top + lineH * (i + 0.5) + (1 - q) * size * 0.4));
  }
  ctx.restore();
}
