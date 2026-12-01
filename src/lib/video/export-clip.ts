/**
 * Moteur d'export : exécute un extrait du plan de montage dans le navigateur.
 *
 * Découpe (trim) → recadrage (crop) → redimensionnement → encodage H.264 + AAC → MP4.
 * Tout se passe sur la machine de l'utilisateur, grâce à WebCodecs (via Mediabunny).
 *
 * Deux chemins, même résultat visuel :
 * - rapide : recadrage fixe confié à Mediabunny (clip sans accroche, sous-titres ni cadrage animé) ;
 * - image par image : chaque image est recadrée et décorée sur un canevas (drawOverlays),
 *   ce qui permet l'accroche, les sous-titres, le cadrage qui bouge et le montage automatique
 *   (compositions 9:16 : plein écran, carré ou image entière sur fond flouté, écran partagé).
 *
 * Hésitations et silences retirés (lib/tighten.ts) : les images et le son des passages retirés
 * sont écartés et tout ce qui suit est avancé d'autant (image et son restent synchrones : chaque
 * image garde l'instant exact du son qui l'accompagne). Chaque raccord du son est un fondu enchaîné
 * placé dans une pause (lib/speech/cut-stream.ts) : ni clic, ni trou dans l'ambiance. Le son
 * gardé n'est retouché ni en hauteur ni en vitesse.
 *
 * Volume harmonisé (lib/audio/level.ts, activé par défaut) : le gain du clip (gain fixe + correction
 * lente) est appliqué avant les coupes, puis un limiteur à anticipation (lib/audio/limiter.ts)
 * retient les crêtes sous -1,5 dBFS. Le son sort 5 ms plus tard du limiteur mais chaque morceau
 * garde l'instant exact de son premier échantillon : image et son restent synchrones. Désactivé :
 * le son passe exactement comme avant.
 *
 * Améliorer la voix (lib/audio/denoise.ts, facultatif) : le son du clip est débruité une fois,
 * avant l'encodage (lib/audio/voice-audio.ts, gardé en mémoire), puis chaque morceau du son exporté
 * est REMPLACÉ par sa version traitée, au sample près, avant le gain : jamais traité deux fois,
 * image et son toujours synchrones. Le volume harmonisé se règle alors sur le son débruité
 * (bruit de fond plus bas : lib/audio/voice.ts). Échec du débruitage : son d'origine, prévenu.
 *
 * Amélioration de la qualité (lib/enhance, facultative) : les zones de la source agrandies par la
 * composition passent par la carte graphique (nettoyage temporel, agrandissement Lanczos ou IA,
 * netteté) avant l'accroche et les sous-titres, dans le même encodage (aucun ré-encodage en plus).
 * Si la carte échoue, l'export continue sans amélioration (avertissement) : le clip reste exportable.
 *
 * Cartons du Brand Kit (lib/brand/card.ts, étape 5c) : introduction et conclusion générées (logo et
 * texte sur la couleur principale), ajoutées avant et après le clip dans le même encodage : tout le
 * clip (image et son) est décalé de la durée de l'introduction, silence pendant les cartons.
 *
 * B-Roll automatiques (lib/broll/export.ts, Pro et Ultra) : les vidéos d'illustration sont
 * téléchargées en HD au début de l'export (15 % de la progression), puis posées en plein cadre 9:16
 * pendant leurs passages, avant l'accroche et les sous-titres. Une vidéo impossible à télécharger :
 * passage exporté sans illustration, avec un avertissement.
 */
import {
  clipFileStem,
  EXPORT_RESOLUTION,
  needsCompositing,
  validateClip,
  type Clip,
  type Resolution,
} from "../edit-plan";
import { createScratch } from "../montage/render";
import type { BrollExport } from "../broll/export";
import { hasBroll } from "../broll/export";
import type { EnhancePlan } from "../enhance/analyze";
import { drawEnhancedFrame } from "../enhance/frame";
import type { Enhancer } from "../enhance/gpu";
import { activeLevel, levelGainAt, planGain, type GainPlan, type LevelMeasure } from "../audio/level";
import { levelAfterVoice, voiceEnabled, voiceStrength, type DenoiseReport } from "../audio/voice";
import { fillProcessed, processedClipAudio, type VoiceAudio } from "../audio/voice-audio";
import { applyGain, createTimedLimiter } from "../audio/limiter";
import { createCutStream } from "../speech/cut-stream";
import { activeCuts, displayClip, removedBefore } from "../tighten";
import { computeCrop, outputSize } from "./crop";
import { cardFrames, type BrandFont, type CardSpec } from "../brand/kit";
import type { BrandOverlay } from "../brand/logo";
import { drawOverlays, loadOverlayFont } from "./overlays";
import { t } from "../../i18n";
import { ExportError } from "./export-error";
import { repairAacTrack } from "./aac-config";

export { ExportError };

export interface ExportResult {
  blob: Blob;
  fileName: string;
  width: number;
  height: number;
  /** Problèmes non bloquants (ex. : son impossible à encoder). */
  warnings: string[];
  /** Chemin utilisé (utile pour les mesures). */
  mode: "fast" | "composited";
  /** Amélioration réellement appliquée (none : désactivée, impossible ou inutile). */
  enhanced: EnhancePlan["method"];
  /** Durée de l'export, en secondes. */
  seconds: number;
  /** Voix améliorée : compte rendu du débruitage (null : désactivé ou impossible). */
  voice: DenoiseReport | null;
}

export interface ExportOptions {
  file: File;
  clip: Clip;
  clipNumber: number;
  resolution: Resolution;
  onProgress?: (progress: number) => void;
  signal?: AbortSignal;
  /** Forcer le rendu image par image (mesures et tests). */
  forceComposite?: boolean;
  /** Amélioration de la qualité choisie par l'analyse (lib/enhance) ; absente : aucune. */
  enhance?: EnhancePlan | null;
  /** Brand Kit : logo, couleurs et filigrane posés sur chaque image (lib/brand/logo.ts) ; absent : aucun. */
  brand?: BrandOverlay | null;
  /** Brand Kit : police des sous-titres et de l'accroche ; absente : TikTok Sans. */
  font?: BrandFont | null;
}

let aacSetup: Promise<void> | null = null;

/** Certains navigateurs n'ont pas d'encodeur AAC : on charge alors celui de Mediabunny. */
function ensureAacEncoder(canEncodeAudio: (codec: "aac") => Promise<boolean>) {
  aacSetup ??= (async () => {
    if (!(await canEncodeAudio("aac"))) {
      const { registerAacEncoder } = await import("@mediabunny/aac-encoder");
      registerAacEncoder();
    }
  })();
  return aacSetup;
}

export function isExportSupported(): boolean {
  return typeof window !== "undefined" && "VideoEncoder" in window && "VideoDecoder" in window;
}

export async function exportClip(options: ExportOptions): Promise<ExportResult> {
  const { file, clip, clipNumber, resolution, onProgress, signal } = options;
  const startedAt = performance.now();

  if (!isExportSupported()) {
    throw new ExportError(
      t.errors.noEncoder,
    );
  }

  const m = await import("mediabunny");
  await ensureAacEncoder(m.canEncodeAudio);

  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  // Vidéos d'illustration (B-Roll) décodées pendant l'export : libérées à la fin, même en cas d'erreur.
  let broll: BrollExport | null = null;
  try {
    const videoTrack = await input.getPrimaryVideoTrack();
    if (!videoTrack) throw new ExportError(t.errors.noVideoTrack);

    const [srcWidth, srcHeight, duration, audioTrack] = await Promise.all([
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      input.computeDuration(),
      input.getPrimaryAudioTrack(),
    ]);

    repairAacTrack(audioTrack);
    const problems = validateClip(clip, duration);
    if (problems.length > 0) throw new ExportError(problems.join(" "));

    // Montage automatique : sortie toujours en 9:16.
    const aspect = clip.composition?.segments.length ? "9:16" : clip.aspect;
    const crop = computeCrop(srcWidth, srcHeight, aspect, clip.framing.x, clip.framing.y);
    const size = outputSize(aspect, resolution);
    const wantsEnhance = Boolean(options.enhance && options.enhance.method !== "none");
    const withBroll = hasBroll(clip);
    const composite = options.forceComposite || needsCompositing(clip) || wantsEnhance || withBroll || Boolean(options.brand);

    if (!(await m.canEncodeVideo("avc", { width: size.width, height: size.height }))) {
      throw new ExportError(
        t.errors.noH264(size.width, size.height),
      );
    }

    // Passages retirés (hésitations, silences) ; les mots retirés disparaissent aussi des sous-titres.
    const cuts = activeCuts(clip);
    const shown = displayClip(clip);

    const warnings: string[] = [];
    // B-Roll : vidéos téléchargées maintenant (début de la progression), lues ensuite image par image.
    const brollShare = withBroll ? 0.15 : 0;
    if (withBroll) {
      try {
        const { prepareBrollExport } = await import("../broll/export");
        broll = await prepareBrollExport(m, clip, size.width, size.height, {
          signal,
          onProgress: (p) => onProgress?.(p * brollShare),
        });
      } catch (e) {
        if (signal?.aborted) throw new ExportError(t.errors.exportCancelled);
        throw e;
      }
      if (broll?.missing) warnings.push(t.broll.exportMissing(broll.missing));
    }
    // Amélioration : moteur prêt avant le premier image (sinon export sans amélioration, prévenu).
    let enhancer: Enhancer | null = null;
    if (wantsEnhance) {
      try {
        const { createEnhancer } = await import("../enhance/session");
        enhancer = await createEnhancer(options.enhance!);
      } catch (e) {
        console.error(e);
      }
      if (!enhancer) warnings.push(t.enhance.unavailable);
    }

    // Cartons du Brand Kit (rendu image par image seulement : c'est toujours le cas avec une identité).
    const cards = composite ? (options.brand?.cards ?? null) : null;
    const intro = cards?.intro ? cards.seconds : 0;
    const outro = cards?.outro ? cards.seconds : 0;
    const cardPlan = cards && (intro || outro) ? await prepareCards(cards, options.brand?.mark ?? null, options.font ?? null, size.width, size.height) : null;

    const output = new m.Output({
      format: new m.Mp4OutputFormat(),
      target: new m.BufferTarget(),
    });

    const video = composite
      ? {
          codec: "avc" as const,
          bitrate: m.QUALITY_HIGH,
          forceTranscode: true,
          processedWidth: size.width,
          processedHeight: size.height,
          process: withCards(m, clip.start, clip.end, cuts, cardPlan, withCuts(
            m,
            clip.start,
            cuts,
            await createFrameRenderer(shown, srcWidth, srcHeight, size.width, size.height, enhancer, broll, () => {
              // Carte graphique en échec pendant l'export : la suite est exportée sans amélioration.
              enhancer?.dispose();
              enhancer = null;
              warnings.push(t.enhance.failedMidway);
            }, options.brand ?? null, options.font ?? null),
          )),
        }
      : {
          crop,
          width: size.width,
          height: size.height,
          fit: "cover" as const,
          codec: "avc" as const,
          bitrate: m.QUALITY_HIGH,
          forceTranscode: true,
        };

    // Améliorer la voix : son du clip débruité une fois (gardé en mémoire si déjà calculé dans le
    // studio). Impossible : son d'origine, prévenu.
    let voice: VoiceAudio | null = null;
    if (voiceEnabled(clip) && audioTrack) {
      try {
        voice = await processedClipAudio(file, clip.start, clip.end, voiceStrength(clip), signal);
      } catch (e) {
        if (signal?.aborted) throw new ExportError(t.errors.exportCancelled);
        console.error(e);
      }
      if (!voice) warnings.push(t.voice.unavailable);
    }

    // Volume harmonisé : mesure à jour et activée (sinon le son passe tel quel). Voix débruitée :
    // gain calculé pour le son APRÈS débruitage (bruit de fond plus bas).
    let level = activeLevel(clip);
    if (level && voice) {
      const measure = levelAfterVoice(level.measure, voice.report);
      const plan = planGain(measure);
      level = plan.limitedBy === "quiet" ? null : { measure, plan };
    }
    const conversion = await m.Conversion.init({
      input,
      output,
      trim: { start: clip.start, end: clip.end },
      video,
      audio:
        cuts.length || level || voice || cardPlan
          ? {
              codec: "aac",
              bitrate: m.QUALITY_HIGH,
              forceTranscode: true,
              process: withCardSilence(m, clip.start, clip.end, cuts, cardPlan, cuts.length || level || voice ? cutAudio(m, clip.start, clip.end, cuts, level, voice) : null),
            }
          : { codec: "aac", bitrate: m.QUALITY_HIGH },
    });

    for (const discarded of conversion.discardedTracks) {
      if (discarded.track.type === "audio" && audioTrack) {
        warnings.push(t.errors.mutedClip(discarded.reason));
      }
    }
    if (!conversion.isValid) {
      const reasons = conversion.discardedTracks.map((d) => d.reason).join(", ");
      throw new ExportError(t.errors.exportBrowser(reasons));
    }

    const abort = () => void conversion.cancel();
    signal?.addEventListener("abort", abort, { once: true });
    conversion.onProgress = (p) => onProgress?.(brollShare + (1 - brollShare) * p);

    // Ce que le moteur a réellement fait (netteté HD si le modèle d'IA n'a pas pu être chargé).
    const enhancedWith = enhancer ? enhancer.plan.method : "none";
    try {
      await conversion.execute();
    } catch (error) {
      if (signal?.aborted) throw new ExportError(t.errors.exportCancelled);
      throw error;
    } finally {
      signal?.removeEventListener("abort", abort);
      (enhancer as Enhancer | null)?.dispose();
    }

    const buffer = output.target.buffer;
    if (!buffer) throw new ExportError(t.errors.exportEmpty);

    return {
      blob: new Blob([buffer], { type: "video/mp4" }),
      fileName: `${clipFileStem(file.name, clipNumber, aspect, resolution)}.mp4`,
      width: size.width,
      height: size.height,
      warnings,
      mode: composite ? "composited" : "fast",
      enhanced: warnings.includes(t.enhance.failedMidway) ? "none" : enhancedWith,
      seconds: (performance.now() - startedAt) / 1000,
      voice: voice?.report ?? null,
    };
  } finally {
    // Libère le lecteur et ses décodeurs (le fichier produit est déjà en mémoire).
    (broll as BrollExport | null)?.dispose();
    input.dispose();
  }
}

/**
 * Image de couverture (JPEG 1080 × 1920) : l'image de `time` montée comme dans la vidéo exportée
 * (composition, logo du Brand Kit), avec l'accroche affichée et sans sous-titres.
 */
export async function exportCover(options: {
  file: File;
  clip: Clip;
  time: number;
  clipNumber: number;
  brand?: BrandOverlay | null;
  font?: BrandFont | null;
}): Promise<{ blob: Blob; fileName: string }> {
  const { file, clip, time, clipNumber } = options;
  const m = await import("mediabunny");
  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new ExportError(t.errors.noVideoTrack);
    const [srcWidth, srcHeight] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight()]);
    const sample = await new m.VideoSampleSink(track).getSample(time);
    if (!sample) throw new ExportError(t.errors.exportEmpty);
    const size = outputSize("9:16", EXPORT_RESOLUTION);
    // L'accroche reste affichée sur la couverture, même si elle disparaît après quelques secondes dans le clip.
    const still: Clip = { ...clip, subtitles: undefined, hook: clip.hook && { ...clip.hook, duration: null } };
    try {
      const render = await createFrameRenderer(still, srcWidth, srcHeight, size.width, size.height, null, null, () => {}, options.brand ?? null, options.font ?? null);
      const canvas = await render(sample);
      const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.92));
      if (!blob) throw new ExportError(t.errors.renderCanvas);
      return { blob, fileName: `${clipFileStem(file.name, clipNumber, "9:16", EXPORT_RESOLUTION)}-${t.studio.coverFile}.jpg` };
    } finally {
      sample.close();
    }
  } finally {
    input.dispose();
  }
}

/** Image telle que la fournit Mediabunny (VideoSample), réduite à ce dont on a besoin. */
interface FrameSample {
  timestamp: number;
  draw(ctx: CanvasRenderingContext2D, ...args: number[]): void;
}

/**
 * Prépare la fonction appelée pour chaque image : composition (ou recadrage) à l'instant de l'image,
 * zones agrandies améliorées si demandé, puis accroche et sous-titres par-dessus.
 */
async function createFrameRenderer(
  clip: Clip,
  srcWidth: number,
  srcHeight: number,
  W: number,
  H: number,
  enhancer: Enhancer | null,
  broll: BrollExport | null,
  onEnhanceError: () => void,
  brand: BrandOverlay | null = null,
  font: BrandFont | null = null,
) {
  const family = await loadOverlayFont(font);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new ExportError(t.errors.renderCanvas);
  ctx.imageSmoothingQuality = "high";

  // Les instants fournis peuvent partir de 0 (début de l'extrait) ou du début de la source :
  // on le déduit de la première image.
  const composition = clip.composition?.segments.length ? clip.composition : null;
  const scratch = composition ? createScratch(W, H) : null;
  const zones = new Map<string, OffscreenCanvas>();
  let active = enhancer;

  let offset: number | null = null;

  return async (sample: FrameSample) => {
    offset ??= Math.abs(sample.timestamp - clip.start) < Math.abs(sample.timestamp) ? 0 : clip.start;
    const t = sample.timestamp + offset;
    // Les vidéos de téléphone arrivent déjà remises à l'endroit par Mediabunny
    // (vérifié avec une vidéo tournée de 90°) : on recadre directement.
    const draw = (target: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, sx: number, sy: number, sw: number, sh: number, dx: number, dy: number, dw: number, dh: number) =>
      sample.draw(target as CanvasRenderingContext2D, sx, sy, sw, sh, dx, dy, dw, dh);
    try {
      await drawEnhancedFrame(ctx, W, H, clip, draw, srcWidth, srcHeight, t, scratch, active, zones);
    } catch (e) {
      if (!active) throw e;
      console.error(e);
      active = null;
      onEnhanceError();
      await drawEnhancedFrame(ctx, W, H, clip, draw, srcWidth, srcHeight, t, scratch, null, zones);
    }
    // B-Roll : la vidéo d'illustration de cet instant remplit l'image, sous l'accroche et les sous-titres.
    if (broll) await broll.draw(ctx, t);
    drawOverlays(ctx, W, H, clip, t, family, brand);
    return canvas;
  };
}

// ---------- Hésitations et silences retirés ----------

type Mediabunny = typeof import("mediabunny");
type Cuts = ReturnType<typeof activeCuts>;

/**
 * Instants fournis par Mediabunny : à partir du début de l'extrait (cas habituel) ou de la source.
 * Déduit de la première valeur, comme pour le rendu des images.
 */
function originOf(clipStart: number) {
  let offset: number | null = null;
  return (timestamp: number) => (offset ??= Math.abs(timestamp - clipStart) < Math.abs(timestamp) ? 0 : clipStart);
}

// ---------- Cartons du Brand Kit ----------

interface CardPlan {
  intro: number;
  outro: number;
  /** Dessine le carton à l'instant `t` (secondes depuis son début) et rend l'image. */
  draw: (which: "intro" | "outro", t: number) => HTMLCanvasElement;
}

async function prepareCards(
  cards: { intro: CardSpec | null; outro: CardSpec | null; seconds: number },
  mark: { image: CanvasImageSource; aspect: number } | null,
  font: BrandFont | null,
  W: number,
  H: number,
): Promise<CardPlan> {
  const { drawCard } = await import("../brand/card");
  const face = await loadOverlayFont(font);
  const canvas = document.createElement("canvas");
  canvas.width = W;
  canvas.height = H;
  const ctx = canvas.getContext("2d", { alpha: false });
  if (!ctx) throw new ExportError(t.errors.renderCanvas);
  return {
    intro: cards.intro ? cards.seconds : 0,
    outro: cards.outro ? cards.seconds : 0,
    draw: (which, at) => {
      drawCard(ctx, W, H, (which === "intro" ? cards.intro : cards.outro)!, mark, at, face);
      return canvas;
    },
  };
}

/** Durée du clip monté (passages retirés ôtés), sans les cartons. */
const montedLength = (clipStart: number, clipEnd: number, cuts: Cuts) => clipEnd - clipStart - removedBefore(cuts, clipEnd);

/**
 * Images : le carton d'introduction avant la première image du clip, tout le clip décalé d'autant,
 * puis le carton de conclusion après la dernière (même si celle-ci est dans un passage retiré).
 * Instants rendus dans la même base que ceux reçus (début de l'extrait, ou de la source).
 */
function withCards(
  m: Mediabunny,
  clipStart: number,
  clipEnd: number,
  cuts: Cuts,
  plan: CardPlan | null,
  inner: (sample: import("mediabunny").VideoSample) => Promise<HTMLCanvasElement | import("mediabunny").VideoSample | null>,
) {
  if (!plan) return inner;
  const origin = originOf(clipStart);
  let started = false;
  let finished = false;
  const card = (which: "intro" | "outro", seconds: number, from: number, frame: number) =>
    cardFrames(seconds, frame).map((f) => new m.VideoSample(plan.draw(which, f.t), { timestamp: from + f.start, duration: f.duration }));
  return async (sample: import("mediabunny").VideoSample) => {
    const offset = origin(sample.timestamp);
    const base = clipStart - offset;
    const frame = sample.duration > 0 ? sample.duration : 1 / 30;
    const out: import("mediabunny").VideoSample[] = [];
    if (!started) {
      started = true;
      if (plan.intro) out.push(...card("intro", plan.intro, base, frame));
    }
    const isLast = sample.timestamp + offset + sample.duration >= clipEnd - 1e-4;
    const r = await inner(sample);
    if (r) {
      const shifted = r instanceof m.VideoSample ? r : new m.VideoSample(r, { timestamp: sample.timestamp, duration: sample.duration });
      shifted.setTimestamp(shifted.timestamp + plan.intro);
      out.push(shifted);
    }
    if (isLast && !finished) {
      finished = true;
      if (plan.outro) out.push(...card("outro", plan.outro, base + plan.intro + montedLength(clipStart, clipEnd, cuts), frame));
    }
    return out.length ? out : null;
  };
}

/** Son : silence pendant les cartons, le son du clip (traité ou non) décalé de l'introduction. */
function withCardSilence(
  m: Mediabunny,
  clipStart: number,
  clipEnd: number,
  cuts: Cuts,
  plan: CardPlan | null,
  inner: ((sample: import("mediabunny").AudioSample) => import("mediabunny").AudioSample | import("mediabunny").AudioSample[] | null) | null,
) {
  const pass = inner ?? ((sample: import("mediabunny").AudioSample) => sample.clone());
  if (!plan) return pass;
  const origin = originOf(clipStart);
  let started = false;
  let finished = false;
  const silence = (rate: number, channels: number, timestamp: number, seconds: number) =>
    new m.AudioSample({ data: new Float32Array(Math.round(seconds * rate) * channels), format: "f32-planar", numberOfChannels: channels, sampleRate: rate, timestamp });
  return (sample: import("mediabunny").AudioSample) => {
    const offset = origin(sample.timestamp);
    const base = clipStart - offset;
    const rate = sample.sampleRate;
    const channels = sample.numberOfChannels;
    const out: import("mediabunny").AudioSample[] = [];
    if (!started) {
      started = true;
      if (plan.intro) out.push(silence(rate, channels, base, plan.intro));
    }
    const isLast = sample.timestamp + offset + sample.numberOfFrames / rate >= clipEnd - 2 / rate;
    const r = pass(sample);
    for (const x of r === null ? [] : Array.isArray(r) ? r : [r]) {
      x.setTimestamp(x.timestamp + plan.intro);
      out.push(x);
    }
    if (isLast && !finished) {
      finished = true;
      if (plan.outro) out.push(silence(rate, channels, base + plan.intro + montedLength(clipStart, clipEnd, cuts), plan.outro));
    }
    return out.length ? out : null;
  };
}

/** Images : celles des passages retirés sont écartées, les suivantes avancées d'autant. */
function withCuts(
  m: Mediabunny,
  clipStart: number,
  cuts: Cuts,
  render: (sample: FrameSample) => Promise<HTMLCanvasElement>,
): (sample: import("mediabunny").VideoSample) => Promise<HTMLCanvasElement | import("mediabunny").VideoSample | null> {
  if (!cuts.length) return render;
  const origin = originOf(clipStart);
  return async (sample) => {
    const offset = origin(sample.timestamp);
    const mid = sample.timestamp + offset + sample.duration / 2;
    if (cuts.some((c) => mid >= c.start && mid < c.end)) return null;
    const canvas = await render(sample);
    const shift = removedBefore(cuts, sample.timestamp + offset);
    return new m.VideoSample(canvas, { timestamp: sample.timestamp - shift, duration: sample.duration });
  };
}

/**
 * Son : les passages retirés sont écartés et la suite avancée d'autant, avec un fondu enchaîné à
 * chaque raccord (lib/speech/cut-stream.ts). Les morceaux loin de toute coupe passent tels quels.
 * Voix améliorée (`voice`) : chaque morceau est d'abord remplacé par sa version débruitée (mêmes
 * instants), une seule fois. Volume harmonisé (`level`) : gain avant les coupes (instants de la
 * source), limiteur après (le son monté) ; les derniers échantillons retenus par le limiteur sont
 * rendus avec le dernier morceau.
 */
function cutAudio(
  m: Mediabunny,
  clipStart: number,
  clipEnd: number,
  cuts: Cuts,
  level: { measure: LevelMeasure; plan: GainPlan } | null,
  voice: VoiceAudio | null,
) {
  const origin = originOf(clipStart);
  let stream: ReturnType<typeof createCutStream> | null = null;
  let limiter: ReturnType<typeof createTimedLimiter> | null = null;
  let finished = false;
  return (sample: import("mediabunny").AudioSample) => {
    const offset = origin(sample.timestamp);
    const rate = sample.sampleRate;
    const channels = sample.numberOfChannels;
    const frames = sample.numberOfFrames;
    stream ??= createCutStream(cuts, clipStart, clipEnd, rate, channels);
    const planes = Array.from({ length: channels }, (_, plane) => {
      const data = new Float32Array(frames);
      sample.copyTo(data, { planeIndex: plane, format: "f32-planar" });
      return data;
    });
    const at = sample.timestamp + offset;
    if (voice) fillProcessed(voice, planes, at);
    if (level) {
      const db = (t: number) => 10 ** (levelGainAt(level.measure, level.plan, t) / 20);
      applyGain(planes, db(at), db(at + frames / rate));
    }
    const out = stream.push(at, planes);
    // Instants de sortie dans la même base que ceux reçus (début de l'extrait, ou de la source).
    const toSample = (time: number, data: Float32Array[]) => {
      const n = data[0].length;
      const flat = new Float32Array(n * channels);
      for (let c = 0; c < channels; c++) flat.set(data[c], c * n);
      return new m.AudioSample({ data: flat, format: "f32-planar", numberOfChannels: channels, sampleRate: rate, timestamp: clipStart + time - offset });
    };
    if (!level) {
      if (!out) return null;
      // Morceau intact… sauf si sa voix a été débruitée : on rend alors les échantillons traités.
      if (out.untouched && !voice) {
        const copy = sample.clone();
        copy.setTimestamp(clipStart + out.time - offset);
        return copy;
      }
      return toSample(out.time, out.planes);
    }
    if (finished) return null;
    limiter ??= createTimedLimiter(rate, channels);
    const chunks = out ? limiter.push(out.time, out.planes) : [];
    // Fin du clip atteinte : le limiteur rend ce qu'il retenait encore (5 ms).
    if (at + frames / rate >= clipEnd - 2 / rate) {
      finished = true;
      chunks.push(...limiter.flush());
    }
    const samples = chunks.filter((c) => c.planes[0].length > 0).map((c) => toSample(c.time, c.planes));
    return samples.length ? samples : null;
  };
}
