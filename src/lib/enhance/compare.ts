/**
 * Comparaison avant / après sur une image du clip (sur demande, dans le studio) : la même image
 * composée deux fois, sans puis avec l'amélioration, recadrée au pixel près (zoom 100 %) autour de
 * la zone principale. Accroche et sous-titres ne sont pas dessinés : on compare l'image seule.
 */
import type { Clip } from "../edit-plan";
import { createScratch } from "../montage/render";
import type { EnhancePlan } from "./analyze";
import { drawEnhancedFrame, enhanceable, sourceCalls } from "./frame";
import { createEnhancer } from "./session";

const W = 1080;
const H = 1920;
const CROP = 520;

export async function renderComparison(file: File, clip: Clip, plan: EnhancePlan, at = 0.5): Promise<{ before: Blob; after: Blob }> {
  const m = await import("mediabunny");
  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  const enhancer = await createEnhancer(plan);
  if (!enhancer) throw new Error("no gpu");
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new Error("no video track");
    const srcW = await track.getDisplayWidth();
    const srcH = await track.getDisplayHeight();
    const t = clip.start + at * (clip.end - clip.start);
    const sample = await new m.VideoSampleSink(track).getSample(t);
    if (!sample) throw new Error("no frame");
    try {
      const draw = (ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, ...a: number[]) =>
        sample.draw(ctx, a[0], a[1], a[2], a[3], a[4], a[5], a[6], a[7]);
      // Zone montrée : centre de la plus grande zone améliorée de l'image.
      const calls = sourceCalls(clip, W, H, srcW, srcH, t).filter(enhanceable);
      const main = calls.reduce((a, b) => (b.dw * b.dh > a.dw * a.dh ? b : a), calls[0] ?? { dx: 0, dy: 0, dw: W, dh: H });
      const cx = Math.round(Math.min(W - CROP / 2, Math.max(CROP / 2, main.dx + main.dw / 2)));
      const cy = Math.round(Math.min(H - CROP / 2, Math.max(CROP / 2, main.dy + main.dh * 0.4)));
      const shot = async (withEnhancer: boolean) => {
        const canvas = new OffscreenCanvas(W, H);
        const ctx = canvas.getContext("2d", { alpha: false })!;
        ctx.imageSmoothingQuality = "high";
        await drawEnhancedFrame(ctx, W, H, clip, draw, srcW, srcH, t, createScratch(W, H), withEnhancer ? enhancer : null, new Map());
        const crop = new OffscreenCanvas(CROP, CROP);
        crop.getContext("2d")!.drawImage(canvas, cx - CROP / 2, cy - CROP / 2, CROP, CROP, 0, 0, CROP, CROP);
        return crop.convertToBlob({ type: "image/png" });
      };
      return { before: await shot(false), after: await shot(true) };
    } finally {
      sample.close();
    }
  } finally {
    enhancer.dispose();
    input.dispose();
  }
}
