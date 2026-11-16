/**
 * Amélioration de la qualité — analyse de la source et choix du traitement (fonctions pures,
 * testées dans tests/enhance.test.ts ; mêmes formules que la référence Python bench/upscale/enh.py).
 *
 * L'utilisateur n'a qu'un interrupteur : le moteur mesure la vidéo (résolution réellement utilisée
 * par le cadrage 9:16, débit, bruit, blocs de compression, flou) et choisit :
 * - « none »    : la source a déjà assez de pixels → rien à faire (rendu habituel) ;
 * - « classic » : agrandissement Lanczos-3 anti-halo + netteté adaptative (instantané, carte graphique) ;
 * - « ai »      : super-résolution Real-ESRGAN compacte, avec filtre temporel, mélange fidèle et
 *                 rétroprojection (jamais de détails inventés à l'excès ; image stable d'une image à l'autre).
 */

export type EnhanceMethod = "none" | "classic" | "ai";
/** Choix de l'utilisateur : automatique (recommandé), ou forcer le traitement rapide / l'IA. */
export type EnhanceChoice = "auto" | "classic" | "ai";

/** Réglage gardé avec le clip (absent : amélioration désactivée). */
export interface ClipEnhance {
  enabled: boolean;
  choice: EnhanceChoice;
}

export interface SourceMetrics {
  /** Largeur et hauteur de la vidéo source (affichage). */
  width: number;
  height: number;
  /** Agrandissement réellement appliqué à la zone principale du cadrage (1 = aucun). */
  scale: number;
  /** Débit vidéo en bits par pixel et par image (fichier entier). */
  bpp: number;
  /** Bruit estimé (écart type, niveaux 0..255, zones sans contour). */
  noise: number;
  /** Blocs de compression : écart aux frontières 8 px / écart ailleurs (≈ 1 = pas de blocs). */
  blockiness: number;
  /** Flou (Crété-Roffet) : 0 = net, 1 = très flou. */
  blur: number;
}

export type EnhanceReason =
  | "enough-pixels"
  | "small-scale"
  | "clean-source"
  | "compressed"
  | "noisy"
  | "soft"
  | "large-scale"
  | "ai-locked"
  | "no-gpu"
  | "ai-too-slow"
  | "forced";

export interface EnhancePlan {
  method: EnhanceMethod;
  /** Agrandissement (zone principale). */
  scale: number;
  /** Bruit retenu pour le filtre temporel (niveaux 0..255). */
  sigma: number;
  /** Filtre temporel adapté au mouvement (zones immobiles moyennées, mouvements intacts). */
  temporal: boolean;
  /** Netteté CAS (0 à 1) appliquée en dernier. */
  sharpen: number;
  /** Part de l'IA dans le mélange avec l'agrandissement classique (fidélité). */
  beta: number;
  /** Rétroprojection : l'image finale, réduite, doit redonner la source. */
  backproject: boolean;
  /** Mélange des poids de l'IA : 1 = modèle standard, 0 = modèle débruiteur (« wdn »). */
  denoise: number;
  reasons: EnhanceReason[];
  /** Source très dégradée : prévenir que tout ne peut pas être reconstruit. */
  degraded: boolean;
}

/** Au-dessous, l'agrandissement est négligeable : rien à améliorer. */
export const MIN_SCALE = 1.05;
/** À partir de cet agrandissement, l'IA apporte un gain visible sur une source abîmée (bancs du 15/11/2026). */
export const AI_MIN_SCALE = 1.5;
/** À partir de cet agrandissement, l'IA sert même sur une source propre (720p cadrée en 9:16 : ×2,7). */
export const AI_STRONG_SCALE = 2.2;
/**
 * Au-delà de ce temps de traitement estimé (carte graphique de l'utilisateur), le mode automatique
 * renonce à l'IA (netteté HD, quelques secondes) ; l'utilisateur peut toujours la forcer. Mesure du
 * 15/11 sur Intel Xe-LPG : IA ≈ 0,39 s par image pour une source 480p, 0,92 s pour une source 720p.
 */
export const AI_AUTO_MAX_SECONDS = 600;
/** Version du moteur : entre dans la clé du cache des exports. */
export const ENHANCE_ENGINE = 1;

// ---------- mesures (sur la luminance, niveaux 0..255) ----------

/** Luminance (BT.601) d'une image RGBA. */
export function lumaOf(rgba: Uint8ClampedArray | Uint8Array, w: number, h: number): Float32Array {
  const y = new Float32Array(w * h);
  for (let i = 0, j = 0; i < y.length; i++, j += 4) y[i] = 0.299 * rgba[j] + 0.587 * rgba[j + 1] + 0.114 * rgba[j + 2];
  return y;
}

/** Bruit (Immerkær 1996) mesuré dans les 60 % de pixels les moins contrastés. */
export function noiseSigma(Y: Float32Array, w: number, h: number): number {
  if (w < 3 || h < 3) return 0;
  const r: number[] = [];
  const g: number[] = [];
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const at = (dx: number, dy: number) => Y[(y + dy) * w + x + dx];
      const lap = at(-1, -1) - 2 * at(0, -1) + at(1, -1) - 2 * at(-1, 0) + 4 * at(0, 0) - 2 * at(1, 0) + at(-1, 1) - 2 * at(0, 1) + at(1, 1);
      const gx = at(1, -1) + 2 * at(1, 0) + at(1, 1) - at(-1, -1) - 2 * at(-1, 0) - at(-1, 1);
      const gy = at(-1, 1) + 2 * at(0, 1) + at(1, 1) - at(-1, -1) - 2 * at(0, -1) - at(1, -1);
      r.push(Math.abs(lap));
      g.push(Math.hypot(gx, gy));
    }
  }
  const limit = quantile(g, 0.6);
  let s = 0;
  let n = 0;
  for (let i = 0; i < r.length; i++) {
    if (g[i] < limit) {
      s += r[i];
      n++;
    }
  }
  return n ? (Math.sqrt(Math.PI / 2) / 6) * (s / n) : 0;
}

/** Blocs de compression : écart horizontal moyen aux frontières de 8 px, rapporté à l'écart ailleurs. */
export function blockiness(Y: Float32Array, w: number, h: number): number {
  let at = 0;
  let na = 0;
  let other = 0;
  let no = 0;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w - 1; x++) {
      const d = Math.abs(Y[y * w + x + 1] - Y[y * w + x]);
      if (x % 8 === 7) {
        at += d;
        na++;
      } else {
        other += d;
        no++;
      }
    }
  }
  return na && no ? at / na / Math.max(other / no, 1e-3) : 1;
}

/** Flou perçu (Crété-Roffet 2007) : 0 = net, 1 = très flou. */
export function blurMetric(Y: Float32Array, w: number, h: number): number {
  const box = (vertical: boolean) => {
    const out = new Float32Array(w * h);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let s = 0;
        for (let k = -4; k <= 4; k++) {
          const xx = vertical ? x : Math.min(w - 1, Math.max(0, x + k));
          const yy = vertical ? Math.min(h - 1, Math.max(0, y + k)) : y;
          s += Y[yy * w + xx];
        }
        out[y * w + x] = s / 9;
      }
    }
    return out;
  };
  const one = (B: Float32Array, vertical: boolean) => {
    let sF = 0;
    let sV = 0;
    for (let y = 0; y < (vertical ? h - 1 : h); y++) {
      for (let x = 0; x < (vertical ? w : w - 1); x++) {
        const i = y * w + x;
        const j = vertical ? i + w : i + 1;
        const dF = Math.abs(Y[j] - Y[i]);
        const dB = Math.abs(B[j] - B[i]);
        sF += dF;
        sV += Math.max(0, dF - dB);
      }
    }
    return sF > 0 ? (sF - sV) / sF : 1;
  };
  return Math.max(one(box(true), true), one(box(false), false));
}

function quantile(values: number[], q: number): number {
  if (!values.length) return 0;
  const s = [...values].sort((a, b) => a - b);
  return s[Math.min(s.length - 1, Math.max(0, Math.floor(q * (s.length - 1))))];
}

/** Débit vidéo en bits par pixel et par image. */
export function bitsPerPixel(fileBytes: number, seconds: number, width: number, height: number, fps: number): number {
  if (!(seconds > 0 && width > 0 && height > 0 && fps > 0)) return 0;
  return (fileBytes * 8) / (seconds * width * height * fps);
}

/** Moyenne des mesures de plusieurs images (médiane, robuste aux images noires ou aux fondus). */
export function combineFrames(frames: { noise: number; blockiness: number; blur: number }[]) {
  const med = (k: "noise" | "blockiness" | "blur") => {
    const v = frames.map((f) => f[k]).filter(Number.isFinite).sort((a, b) => a - b);
    return v.length ? v[Math.floor(v.length / 2)] : 0;
  };
  return { noise: med("noise"), blockiness: med("blockiness"), blur: med("blur") };
}

// ---------- décision ----------

export interface DecideOptions {
  choice: EnhanceChoice;
  /** Offre : IA permise (Pro, Ultra ou développeur). */
  aiAllowed: boolean;
  /** Carte graphique utilisable (WebGPU). */
  gpu: boolean;
  /** Temps estimé de l'IA sur cet appareil (secondes) ; absent : inconnu. */
  aiSeconds?: number | null;
}

/**
 * Choix du traitement. Règles tirées des bancs d'essai (voir bench/upscale/README.md) :
 * - pas d'agrandissement → rien ;
 * - petit agrandissement (< ×1,5), ou source propre peu agrandie (< ×2,2, ex. 1080p cadrée en 9:16) :
 *   Lanczos + netteté (l'IA coûterait du temps pour un gain faible) ;
 * - fort agrandissement (≥ ×2,2), ou ≥ ×1,5 sur une source compressée, bruitée ou floue : IA ;
 * - toujours fidèle : mélange avec l'agrandissement classique, modèle débruiteur mêlé.
 */
export function decide(m: SourceMetrics, o: DecideOptions): EnhancePlan {
  const compressed = m.bpp > 0 && m.bpp < 0.06 ? true : m.blockiness > 1.25;
  const veryCompressed = (m.bpp > 0 && m.bpp < 0.025) || m.blockiness > 1.6;
  const noisy = m.noise > 3;
  const soft = m.blur > 0.5;
  // Bruit retenu pour le filtre temporel : bruit mesuré, relevé par les blocs de compression.
  const sigma = clamp(Math.max(m.noise, 1) + 6 * Math.max(0, m.blockiness - 1) + (veryCompressed ? 1.5 : 0), 1, 12);
  const reasons: EnhanceReason[] = [];
  const base = { scale: m.scale, sigma, temporal: true, backproject: false, beta: 0, denoise: 1, degraded: false };

  if (!o.gpu) return { ...base, method: "none", sharpen: 0, reasons: ["no-gpu"] };
  if (m.scale < MIN_SCALE && o.choice === "auto") return { ...base, method: "none", sharpen: 0, reasons: ["enough-pixels"] };

  if (compressed) reasons.push("compressed");
  if (noisy) reasons.push("noisy");
  if (soft) reasons.push("soft");

  // L'IA vaut son temps de calcul quand l'agrandissement est fort, ou net sur une source abîmée.
  const aiWorth = m.scale >= AI_STRONG_SCALE || (m.scale >= AI_MIN_SCALE && (compressed || noisy || soft));
  let method: EnhanceMethod;
  if (o.choice === "classic") {
    method = "classic";
    reasons.unshift("forced");
  } else if (o.choice === "ai") {
    method = o.aiAllowed ? "ai" : "classic";
    reasons.unshift(o.aiAllowed ? "forced" : "ai-locked");
  } else if (!aiWorth) {
    method = "classic";
    reasons.unshift(m.scale < AI_MIN_SCALE ? "small-scale" : "clean-source");
  } else if (!o.aiAllowed) {
    method = "classic";
    reasons.unshift("ai-locked");
  } else if (o.aiSeconds != null && o.aiSeconds > AI_AUTO_MAX_SECONDS) {
    method = "classic";
    reasons.unshift("ai-too-slow");
  } else {
    method = "ai";
    reasons.unshift("large-scale");
  }

  // Netteté CAS du traitement rapide : plus marquée pour un grand agrandissement (aucune après l'IA).
  const sharpen = method === "classic" ? clamp(0.25 + 0.15 * (m.scale - 1), 0.25, 0.6) : 0;
  // IA, réglages retenus aux bancs d'essai du 15/11 (bench/upscale) : poids mêlés au modèle
  // débruiteur (0,6 ; 0,4 si la source est bruitée) et 75 % d'IA pour 25 % d'agrandissement
  // classique. Sur une source 720p fortement compressée : PSNR et stabilité au moins égaux au rendu
  // actuel, contours nettement plus francs. La rétroprojection, testée, enlevait de la netteté sans
  // rien gagner en stabilité : désactivée.
  const denoise = noisy ? 0.4 : 0.6;
  const beta = method === "ai" ? 0.75 : 0;
  const degraded = m.scale >= 3.5 || veryCompressed;
  return { ...base, method, sharpen, beta, denoise, reasons, degraded };
}

/** Temps estimé (secondes) pour traiter le clip, d'après le débit mesuré de la carte graphique. */
export function estimateSeconds(plan: EnhancePlan, frames: number, regionPixels: number, netPixelsPerSecond: number): number {
  if (plan.method !== "ai") return frames * 0.004; // quelques millisecondes par image
  const strips = 1.15; // marges des bandes du réseau
  return frames * ((regionPixels * strips) / Math.max(1, netPixelsPerSecond) + 0.01);
}

function clamp(v: number, lo: number, hi: number) {
  return Math.min(hi, Math.max(lo, v));
}
