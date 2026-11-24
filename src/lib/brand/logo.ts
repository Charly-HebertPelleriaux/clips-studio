/**
 * Brand Kit : logo choisi par l'utilisateur → petite image gardée avec l'identité ; et logo décodé,
 * prêt à être dessiné sur les clips (aperçu et export, par la même fonction drawBrandMark).
 */
import { BRAND_LOGO_CHARS, BRAND_LOGO_MAX, brandCardsOf, logoRect, type BrandCards, type BrandKit } from "./kit";

/** Types d'image acceptés au choix du fichier (ré-encodés en WebP ou PNG). */
export const LOGO_ACCEPT = "image/png,image/webp,image/jpeg";
/** Fichier trop lourd pour être un logo (avant réduction). */
const LOGO_FILE_MAX = 10 * 1024 * 1024;

export type LogoError = "type" | "heavy" | "unreadable";

/**
 * Prépare le logo : réduit à BRAND_LOGO_MAX px au plus (transparence gardée), ré-encodé en WebP
 * (PNG si le navigateur ne sait pas faire de WebP). Toute image est redessinée : rien d'autre que
 * des pixels n'est gardé (pas de métadonnées, pas de contenu caché).
 */
export async function prepareLogo(file: File): Promise<{ logo: string } | { error: LogoError }> {
  if (!LOGO_ACCEPT.split(",").includes(file.type)) return { error: "type" };
  if (file.size > LOGO_FILE_MAX) return { error: "heavy" };
  let bitmap: ImageBitmap;
  try {
    bitmap = await createImageBitmap(file);
  } catch {
    return { error: "unreadable" };
  }
  try {
    for (const side of [BRAND_LOGO_MAX, 384, 256]) {
      const scale = Math.min(1, side / Math.max(bitmap.width, bitmap.height));
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const ctx = canvas.getContext("2d");
      if (!ctx) return { error: "unreadable" };
      ctx.imageSmoothingQuality = "high";
      ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      let url = canvas.toDataURL("image/webp", 0.9);
      if (!url.startsWith("data:image/webp")) url = canvas.toDataURL("image/png");
      if (url.length <= BRAND_LOGO_CHARS) return { logo: url };
    }
    return { error: "heavy" };
  } finally {
    bitmap.close();
  }
}

/** Logo prêt à dessiner, avec sa place choisie dans l'identité. */
export interface BrandMark {
  image: CanvasImageSource;
  /** Largeur / hauteur du logo. */
  aspect: number;
  corner: BrandKit["logoCorner"];
  size: BrandKit["logoSize"];
  opacity: number;
}

/** Logos déjà décodés (par contenu) : changer la place ou l'opacité ne redécode rien. */
const decoded = new Map<string, Promise<HTMLImageElement>>();

function decodeLogo(logo: string): Promise<HTMLImageElement> {
  let p = decoded.get(logo);
  if (!p) {
    p = new Promise<HTMLImageElement>((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = () => reject(new Error("Logo illisible"));
      img.src = logo;
    });
    // Un logo illisible ne reste pas en mémoire (un nouvel essai reste possible).
    p.catch(() => decoded.delete(logo));
    decoded.set(logo, p);
    while (decoded.size > 12) decoded.delete(decoded.keys().next().value!);
  }
  return p;
}

/** Logo de l'identité, prêt à dessiner ; null sans logo (ou logo illisible). */
export async function brandMarkOf(kit: BrandKit | null | undefined): Promise<BrandMark | null> {
  if (!kit?.logo) return null;
  try {
    const image = await decodeLogo(kit.logo);
    if (!image.naturalWidth || !image.naturalHeight) return null;
    return { image, aspect: image.naturalWidth / image.naturalHeight, corner: kit.logoCorner, size: kit.logoSize, opacity: kit.logoOpacity };
  } catch {
    return null;
  }
}

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Dessine le logo sur une image de W × H pixels (sous l'accroche et les sous-titres). */
export function drawBrandMark(ctx: Ctx, W: number, H: number, mark: BrandMark): void {
  const r = logoRect(W, H, mark.aspect, mark.corner, mark.size);
  ctx.save();
  ctx.globalAlpha = mark.opacity;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(mark.image, r.x, r.y, r.w, r.h);
  ctx.restore();
}

/**
 * Tout ce que l'identité change sur l'image (étape 5b) : logo, couleur du bandeau de l'accroche (son
 * texte est noir ou blanc, le plus lisible), pastille du karaoké (si le clip n'a pas sa propre
 * couleur), filigrane. La police, elle, est donnée à part (`loadOverlayFont`), comme d'habitude.
 */
export interface BrandOverlay {
  mark: BrandMark | null;
  hookBox: string;
  accent: string;
  watermark: string | null;
  /** Cartons d'introduction et de conclusion (export seulement : ils allongent la vidéo). */
  cards: BrandCards | null;
}

export function brandOverlayOf(kit: BrandKit | null | undefined, mark: BrandMark | null): BrandOverlay | null {
  if (!kit) return null;
  return {
    mark,
    hookBox: kit.colors.primary,
    accent: kit.colors.primary,
    watermark: kit.watermark.enabled && kit.watermark.text ? kit.watermark.text : null,
    cards: kit.cards ? brandCardsOf(kit) : null,
  };
}
