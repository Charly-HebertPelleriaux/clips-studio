/**
 * Brand Kit (étape 5a, 24/11) : identités visuelles de l'utilisateur (nom, logo, couleurs, place du
 * logo sur les clips). Fichier sans React ni navigateur : forme, valeurs par défaut, contrôle des
 * valeurs relues sans confiance (navigateur, compte), et place du logo sur l'image.
 *
 * - Gardées dans le navigateur (state/brand.ts) et, avec un compte, dans la table brand_kits.
 * - L'identité utilisée est une préférence de montage (`brandKit`) : générale, ou propre à une vidéo.
 * - Le logo est une petite image (BRAND_LOGO_MAX px au plus) en « data URL » PNG ou WebP, préparée par
 *   lib/brand/logo.ts ; aucune autre forme (SVG, lien vers un autre site) n'est acceptée.
 * - Étape 5b : police (liste fournie avec le site, BRAND_FONTS), couleur principale sur le bandeau de
 *   l'accroche et la pastille du karaoké, filigrane (texte discret en bas, au centre).
 */
import { validHexColor } from "@/lib/edit-plan";

export const BRAND_CORNERS = ["tl", "tr", "bl", "br"] as const;
export type BrandCorner = (typeof BRAND_CORNERS)[number];
export const BRAND_SIZES = ["small", "medium", "large"] as const;
export type BrandSize = (typeof BRAND_SIZES)[number];

/**
 * Polices proposées (toutes libres, servies par le site : elles marchent toujours à l'export).
 * `cssVar` : variable posée par app/layout.tsx ; `weight` : graisse dessinée (les polices d'affichage
 * n'ont qu'une graisse). « tiktok » : la police habituelle des sous-titres.
 */
export const BRAND_FONTS = [
  { id: "tiktok", label: "TikTok Sans", cssVar: "--font-captions", weight: 800 },
  { id: "montserrat", label: "Montserrat", cssVar: "--font-brand-montserrat", weight: 800 },
  { id: "poppins", label: "Poppins", cssVar: "--font-brand-poppins", weight: 800 },
  { id: "inter", label: "Inter", cssVar: "--font-brand-inter", weight: 800 },
  { id: "bebas", label: "Bebas Neue", cssVar: "--font-brand-bebas", weight: 400 },
  { id: "anton", label: "Anton", cssVar: "--font-brand-anton", weight: 400 },
  { id: "archivo", label: "Archivo Black", cssVar: "--font-brand-archivo", weight: 400 },
  { id: "luckiest", label: "Luckiest Guy", cssVar: "--font-brand-luckiest", weight: 400 },
] as const;
export type BrandFontId = (typeof BRAND_FONTS)[number]["id"];
export type BrandFont = (typeof BRAND_FONTS)[number];
export const brandFontOf = (id: unknown): BrandFont => BRAND_FONTS.find((f) => f.id === id) ?? BRAND_FONTS[0];

/** Nombre d'identités au plus par compte (même limite dans la table brand_kits). */
export const BRAND_KITS_MAX = 10;
export const BRAND_NAME_MAX = 40;
/** Côté le plus long du logo gardé, en pixels. */
export const BRAND_LOGO_MAX = 512;
/** Taille du logo gardé (caractères de la data URL), bien sous la limite de la table (400 Ko). */
export const BRAND_LOGO_CHARS = 300_000;
export const BRAND_OPACITY_MIN = 0.3;
export const BRAND_WATERMARK_MAX = 30;

export interface BrandKit {
  id: string;
  name: string;
  /** Logo : data URL PNG ou WebP (null : pas encore de logo). */
  logo: string | null;
  colors: { primary: string; secondary: string };
  logoCorner: BrandCorner;
  logoSize: BrandSize;
  /** Opacité du logo, de BRAND_OPACITY_MIN à 1. */
  logoOpacity: number;
  /** Police des sous-titres et de l'accroche (BRAND_FONTS). */
  font: BrandFontId;
  /** Filigrane : texte discret (souvent « @pseudo »), en bas au centre de chaque image. */
  watermark: { enabled: boolean; text: string };
  /** Dernière modification (ms) : la plus récente gagne d'un appareil à l'autre. */
  updatedAt: number;
}

export const BRAND_DEFAULTS = {
  colors: { primary: "#ff5a36", secondary: "#ffffff" },
  logoCorner: "tr" as BrandCorner,
  logoSize: "small" as BrandSize,
  logoOpacity: 0.9,
  font: "tiktok" as BrandFontId,
};

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const isBrandKitId = (v: unknown): v is string => typeof v === "string" && UUID.test(v);
const LOGO = /^data:image\/(png|webp);base64,[A-Za-z0-9+/]+={0,2}$/;
export const isBrandLogo = (v: unknown): v is string => typeof v === "string" && v.length <= BRAND_LOGO_CHARS && LOGO.test(v);

export function newBrandKit(id: string, name: string): BrandKit {
  return { id, name: cleanName(name), logo: null, colors: { ...BRAND_DEFAULTS.colors }, logoCorner: BRAND_DEFAULTS.logoCorner, logoSize: BRAND_DEFAULTS.logoSize, logoOpacity: BRAND_DEFAULTS.logoOpacity, font: BRAND_DEFAULTS.font, watermark: { enabled: false, text: "" }, updatedAt: Date.now() };
}

/** Texte court (nom, filigrane) : caractères de contrôle retirés, espaces resserrés. */
export function cleanText(v: unknown, max: number): string {
  // eslint-disable-next-line no-control-regex
  return typeof v === "string" ? v.replace(/[\u0000-\u001f\u007f]/g, "").replace(/\s+/g, " ").trim().slice(0, max) : "";
}
const cleanName = (v: unknown) => cleanText(v, BRAND_NAME_MAX);

/** Identité lue sans confiance (navigateur, compte) ; null si elle est inutilisable. */
export function cleanBrandKit(raw: unknown, id?: unknown): BrandKit | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const kitId = id ?? r.id;
  if (!isBrandKitId(kitId)) return null;
  const colors = (r.colors && typeof r.colors === "object" ? r.colors : {}) as Record<string, unknown>;
  const watermark = (r.watermark && typeof r.watermark === "object" ? r.watermark : {}) as Record<string, unknown>;
  const opacity = typeof r.logoOpacity === "number" && Number.isFinite(r.logoOpacity) ? r.logoOpacity : BRAND_DEFAULTS.logoOpacity;
  return {
    id: kitId,
    name: cleanName(r.name),
    logo: isBrandLogo(r.logo) ? r.logo : null,
    colors: {
      primary: validHexColor(colors.primary) ?? BRAND_DEFAULTS.colors.primary,
      secondary: validHexColor(colors.secondary) ?? BRAND_DEFAULTS.colors.secondary,
    },
    logoCorner: (BRAND_CORNERS as readonly unknown[]).includes(r.logoCorner) ? (r.logoCorner as BrandCorner) : BRAND_DEFAULTS.logoCorner,
    logoSize: (BRAND_SIZES as readonly unknown[]).includes(r.logoSize) ? (r.logoSize as BrandSize) : BRAND_DEFAULTS.logoSize,
    logoOpacity: Math.min(1, Math.max(BRAND_OPACITY_MIN, Math.round(opacity * 100) / 100)),
    font: brandFontOf(r.font).id,
    watermark: { enabled: watermark.enabled === true, text: cleanText(watermark.text, BRAND_WATERMARK_MAX) },
    updatedAt: typeof r.updatedAt === "number" && Number.isFinite(r.updatedAt) ? r.updatedAt : 0,
  };
}

/** Liste d'identités lue sans confiance : valides, sans doublon, BRAND_KITS_MAX au plus. */
export function cleanBrandKits(raw: unknown): BrandKit[] {
  if (!Array.isArray(raw)) return [];
  const out: BrandKit[] = [];
  for (const item of raw) {
    const kit = cleanBrandKit(item);
    if (kit && !out.some((k) => k.id === kit.id)) out.push(kit);
    if (out.length >= BRAND_KITS_MAX) break;
  }
  return out;
}

// ---------- Navigateur et compte ----------

/** Identités gardées dans le navigateur. */
export interface BrandState {
  kits: BrandKit[];
  /** Compte auquel appartient chaque identité (absente : créée sans compte, dans ce navigateur). */
  owners: Record<string, string>;
}

/**
 * Fusion à la connexion du compte `user` : les identités du compte font foi ; celles créées sans compte
 * dans ce navigateur y sont ajoutées (et à envoyer : `upload`), dans la limite de BRAND_KITS_MAX ;
 * celles d'un compte (celui-ci : supprimées ailleurs ; un autre : pas les siennes) ne sont plus montrées.
 */
export function mergeOnSignIn(local: BrandState, remote: BrandKit[], user: string): { next: BrandState; upload: BrandKit[] } {
  const upload: BrandKit[] = [];
  const kits = [...remote];
  for (const kit of local.kits) {
    if (local.owners[kit.id] || kits.some((k) => k.id === kit.id) || kits.length >= BRAND_KITS_MAX) continue;
    kits.push(kit);
    upload.push(kit);
  }
  return { next: { kits, owners: Object.fromEntries(kits.map((k) => [k.id, user])) }, upload };
}

// ---------- Logo sur l'image ----------

/** Largeur du cadre du logo, en part du petit côté de l'image. */
const SIZE_SHARE: Record<BrandSize, number> = { small: 0.18, medium: 0.25, large: 0.33 };
/** Hauteur du cadre : au plus cette part de sa largeur (un logo carré ne devient pas énorme). */
const HEIGHT_SHARE = 0.7;
/** Marge au bord, en part du petit côté de l'image. */
const MARGIN_SHARE = 0.05;

export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Place du logo sur une image de W × H pixels (rapport largeur / hauteur du logo : `aspect`) : le logo
 * tient dans son cadre sans être déformé, dans le coin choisi, à distance du bord.
 */
export function logoRect(W: number, H: number, aspect: number, corner: BrandCorner, size: BrandSize): Rect {
  const unit = Math.min(W, H);
  const boxW = SIZE_SHARE[size] * unit;
  const boxH = boxW * HEIGHT_SHARE;
  const a = Number.isFinite(aspect) && aspect > 0 ? aspect : 1;
  let w = boxW;
  let h = w / a;
  if (h > boxH) {
    h = boxH;
    w = h * a;
  }
  const m = MARGIN_SHARE * unit;
  const x = corner === "tl" || corner === "bl" ? m : W - m - w;
  const y = corner === "tl" || corner === "tr" ? m : H - m - h;
  return { x, y, w, h };
}
