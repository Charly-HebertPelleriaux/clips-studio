/**
 * Miniatures d'une vidéo à des instants donnés (plans du montage intelligent), lues dans le
 * navigateur avec Mediabunny : petites images JPEG aux PROPORTIONS DE LA VIDÉO (160 px sur le plus
 * grand côté, rien n'est rogné : le panneau y redessine le cadrage 9:16 de chaque plan), gardées en
 * mémoire pendant la visite (les 400 plus récentes : environ 3 Mo au plus). Une seule lecture à la
 * fois ; les instants demandés ensemble sont lus dans l'ordre (le décodage avance sans revenir en arrière).
 */

const LONGEST = 160;
/** Miniatures gardées en mémoire au plus (les plus anciennes partent d'abord). */
const MAX_CACHED = 400;
const cache = new Map<string, string>();

function remember(key: string, url: string) {
  cache.delete(key);
  cache.set(key, url);
  while (cache.size > MAX_CACHED) cache.delete(cache.keys().next().value as string);
}
let queue: Promise<unknown> = Promise.resolve();

const keyOf = (file: File, t: number) => `${file.name}|${file.size}|${file.lastModified}|${t.toFixed(2)}|${LONGEST}`;

/** Miniature déjà lue (ou null). */
export function cachedThumbnail(file: File, t: number): string | null {
  return cache.get(keyOf(file, t)) ?? null;
}

/**
 * Lit les miniatures manquantes aux instants `times` (secondes de la vidéo source) et renvoie
 * toutes celles connues. Échec de lecture : pas de miniature (l'interface s'en passe).
 */
export function loadThumbnails(file: File, times: readonly number[], signal?: AbortSignal): Promise<Map<number, string>> {
  const run = queue.then(async () => {
    const missing = [...new Set(times.map((t) => +t.toFixed(2)))].filter((t) => !cache.has(keyOf(file, t))).sort((a, b) => a - b);
    if (missing.length && !signal?.aborted) {
      const m = await import("mediabunny");
      const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
      try {
        const track = await input.getPrimaryVideoTrack();
        if (track) {
          const [w, h] = await Promise.all([track.getDisplayWidth(), track.getDisplayHeight()]);
          const scale = LONGEST / Math.max(w, h, 1);
          const width = Math.max(2, Math.round(w * scale));
          const height = Math.max(2, Math.round(h * scale));
          const sink = new m.CanvasSink(track, { width, height, fit: "fill" });
          const out = document.createElement("canvas");
          out.width = width;
          out.height = height;
          const ctx = out.getContext("2d");
          let k = 0;
          for await (const wrapped of sink.canvasesAtTimestamps(missing)) {
            const t = missing[k++];
            if (signal?.aborted) break;
            if (!wrapped || !ctx) continue;
            ctx.drawImage(wrapped.canvas as CanvasImageSource, 0, 0, width, height);
            remember(keyOf(file, t), out.toDataURL("image/jpeg", 0.72));
          }
        }
      } catch (e) {
        console.warn("Miniatures indisponibles", e);
      } finally {
        input.dispose();
      }
    }
    const found = new Map<number, string>();
    for (const t of times) {
      const url = cache.get(keyOf(file, t));
      if (url) found.set(t, url);
    }
    return found;
  });
  queue = run.catch(() => undefined);
  return run;
}
