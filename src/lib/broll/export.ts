/**
 * B-Roll automatiques à l'export (lib/video/export-clip.ts).
 *
 * 1. Les vidéos d'illustration du clip sont téléchargées à ce moment-là seulement, en HD,
 *    directement depuis Pixabay par le navigateur (simple GET, sans en-tête : Pixabay refuse le
 *    « pré-vol » CORS). Si le fichier HD échoue, le fichier léger de l'aperçu prend le relais ;
 *    si les deux échouent, le passage est exporté sans illustration (avertissement), le clip reste
 *    exportable.
 * 2. Chaque vidéo est décodée par Mediabunny, déjà recadrée en 9:16 à la taille de l'export
 *    (CanvasSink, « cover »), image après image dans l'ordre : l'export avance dans le temps, une
 *    seule lecture de chaque vidéo suffit.
 * 3. Pour chaque image du clip, `draw` pose l'image de la vidéo d'illustration de cet instant
 *    (passage actif : lib/broll/plan.ts) ; l'accroche et les sous-titres sont dessinés ensuite,
 *    par-dessus. Le son reste celui du clip.
 */
import type { BrollSlot, Clip } from "../edit-plan";
import { activeBroll, brollMediaTime } from "./plan";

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
  clip: Pick<Clip, "start" | "end" | "broll">,
  width: number,
  height: number,
  options: { signal?: AbortSignal; onProgress?: (progress: number) => void } = {},
): Promise<BrollExport | null> {
  const slots = exportedBrollSlots(clip);
  if (!slots.length) return null;
  const prepared = new Map<string, Prepared>();
  let missing = 0;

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
      const sink = new m.CanvasSink(track, { width, height, fit: "cover" });
      prepared.set(slot.id, { slot, input, sink, first, iterator: null, current: null, next: null });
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
      const target = p.first + brollMediaTime(slot, t);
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
      if (p.current) ctx.drawImage(p.current.canvas, 0, 0, ctx.canvas.width, ctx.canvas.height);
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
