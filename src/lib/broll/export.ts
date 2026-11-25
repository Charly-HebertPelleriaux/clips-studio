/**
 * B-Roll automatiques à l'export (lib/video/export-clip.ts).
 *
 * 1. Les vidéos d'illustration du clip sont téléchargées à ce moment-là seulement, en HD,
 *    directement depuis Pixabay par le navigateur (simple GET, sans en-tête : Pixabay refuse le
 *    « pré-vol » CORS). Si le fichier HD échoue, le fichier léger de l'aperçu prend le relais ;
 *    si les deux échouent, le passage est exporté sans illustration (avertissement), le clip reste
 *    exportable.
 * 2. Chaque vidéo est décodée par Mediabunny, image après image dans l'ordre : l'export avance dans
 *    le temps, une seule lecture de chaque vidéo suffit. Avec son montage intelligent
 *    (slot.framing, calculé par useAutoBroll), l'image entière est lue puis cadrée plan par plan
 *    comme un clip (drawComposition) ; sinon elle arrive déjà recadrée au centre (CanvasSink, « cover »).
 * 3. Pour chaque image du clip, `draw` pose l'image de la vidéo d'illustration de cet instant
 *    (passage actif : lib/broll/plan.ts) ; l'accroche et les sous-titres sont dessinés ensuite,
 *    par-dessus. Le son reste celui du clip.
 */
import type { BrollSlot, Clip, Composition } from "../edit-plan";
import { createScratch, drawComposition, type Scratch, type SourceDraw } from "../montage/render";
import { activeBroll, brollComposition, brollMediaTime } from "./plan";

type ExportedClip = Pick<Clip, "start" | "end" | "broll" | "composition" | "tighten">;

type Mediabunny = typeof import("mediabunny");
type Wrapped = { canvas: HTMLCanvasElement | OffscreenCanvas; timestamp: number };

/** Passages illustrés (avec une vidéo) qui touchent les bornes du clip. */
export function exportedBrollSlots(clip: Pick<Clip, "start" | "end" | "broll">): BrollSlot[] {
  if (clip.broll?.status !== "ready") return [];
  return clip.broll.slots.filter((s) => s.choice && s.end > clip.start && s.start < clip.end);
}

export const hasBroll = (clip: Pick<Clip, "start" | "end" | "broll">) => exportedBrollSlots(clip).length > 0;

/** Télécharge une vidéo (progression en octets) ; refuse ce qui n'est pas une réponse complète. */
async function download(url: string, signal: AbortSignal | undefined, onBytes: (received: number, total: number) => void): Promise<Blob> {
  const res = await fetch(url, { signal });
  if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
  const total = Number(res.headers.get("content-length")) || 0;
  const reader = res.body.getReader();
  const chunks: Uint8Array[] = [];
  let received = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
    received += value.byteLength;
    onBytes(received, total);
  }
  if (!received) throw new Error("fichier vide");
  return new Blob(chunks as BlobPart[], { type: "video/mp4" });
}

interface Prepared {
  slot: BrollSlot;
  input: { dispose(): void };
  sink: { canvases(start?: number): AsyncGenerator<Wrapped, void, unknown> };
  /** Montage intelligent de la vidéo (images lues entières) ; null : images déjà recadrées. */
  montage: Composition | null;
  first: number;
  iterator: AsyncGenerator<Wrapped, void, unknown> | null;
  current: Wrapped | null;
  next: Wrapped | null;
}

export interface BrollExport {
  /** Pose l'image de la vidéo d'illustration de l'instant `t` (secondes de la source), s'il y en a une. */
  draw(ctx: CanvasRenderingContext2D, t: number): Promise<void>;
  /** Passages exportés sans illustration (vidéo impossible à télécharger ou à lire). */
  missing: number;
  dispose(): void;
}

export async function prepareBrollExport(
  m: Mediabunny,
  clip: ExportedClip,
  width: number,
  height: number,
  options: { signal?: AbortSignal; onProgress?: (progress: number) => void } = {},
): Promise<BrollExport | null> {
  const slots = exportedBrollSlots(clip);
  if (!slots.length) return null;
  const prepared = new Map<string, Prepared>();
  let missing = 0;
  /** Fond flouté des cadrages Carré et Image entière (créé au premier besoin). */
  let scratch: Scratch | null = null;

  for (const [i, slot] of slots.entries()) {
    const media = slot.choice!;
    const progress = (received: number, total: number) =>
      options.onProgress?.((i + (total ? Math.min(1, received / total) : 0.5)) / slots.length);
    let blob: Blob | null = null;
    for (const url of [media.hd.url, media.preview.url]) {
      try {
        blob = await download(url, options.signal, progress);
        break;
      } catch (e) {
        if (options.signal?.aborted) throw e;
        console.warn("B-Roll : téléchargement impossible", url, e);
      }
    }
    if (!blob) {
      missing++;
      continue;
    }
    const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(blob) });
    try {
      const track = await input.getPrimaryVideoTrack();
      if (!track || !(await track.canDecode())) throw new Error("vidéo illisible");
      const first = await track.getFirstTimestamp();
      const montage = brollComposition(slot);
      // Image entière (jusqu'en 4K) : 3 toiles réutilisées (image montrée, suivante, en cours de lecture).
      const sink = montage ? new m.CanvasSink(track, { poolSize: 3 }) : new m.CanvasSink(track, { width, height, fit: "cover" });
      prepared.set(slot.id, { slot, input, sink, montage, first, iterator: null, current: null, next: null });
    } catch (e) {
      console.warn("B-Roll : vidéo illisible", media.hd.url, e);
      input.dispose();
      missing++;
    }
  }
  options.onProgress?.(1);

  return {
    missing,
    async draw(ctx, t) {
      const slot = activeBroll(clip, t);
      const p = slot ? prepared.get(slot.id) : null;
      if (!slot || !p) return;
      const local = brollMediaTime(clip, slot, t);
      const target = p.first + local;
      if (!p.iterator) {
        p.iterator = p.sink.canvases(p.first);
        p.current = (await p.iterator.next()).value ?? null;
        p.next = (await p.iterator.next()).value ?? null;
      }
      // Images dans l'ordre : on avance jusqu'à la dernière image commencée à cet instant.
      while (p.next && p.next.timestamp <= target + 1e-3) {
        p.current = p.next;
        const n = await p.iterator.next();
        p.next = n.done ? null : n.value;
      }
      if (!p.current) return;
      const frame = p.current.canvas;
      if (p.montage) {
        scratch ??= createScratch(ctx.canvas.width, ctx.canvas.height);
        const draw: SourceDraw = (c, sx, sy, sw, sh, dx, dy, dw, dh) => c.drawImage(frame, sx, sy, sw, sh, dx, dy, dw, dh);
        if (drawComposition(ctx, ctx.canvas.width, ctx.canvas.height, draw, frame.width, frame.height, p.montage, local, scratch)) return;
      }
      ctx.drawImage(frame, 0, 0, ctx.canvas.width, ctx.canvas.height);
    },
    dispose() {
      for (const p of prepared.values()) {
        void p.iterator?.return(undefined);
        p.input.dispose();
      }
      prepared.clear();
    },
  };
}
