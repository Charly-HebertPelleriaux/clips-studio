/**
 * Ce que le navigateur et l'appareil savent faire, vérifié une fois avant d'exporter.
 * Sert à prévenir clairement plutôt qu'échouer en cours d'export.
 */

export interface Capabilities {
  /** Encodage vidéo dans le navigateur (WebCodecs). */
  webcodecs: boolean;
  h264720: boolean;
  h2641080: boolean;
  /** Mémoire annoncée par le navigateur, en Go (Chrome et Edge seulement). */
  memoryGb: number | null;
  /** Appareil modeste : on conseille le 720p et des clips courts. */
  lowMemory: boolean;
}

let cached: Promise<Capabilities> | null = null;

export function checkCapabilities(): Promise<Capabilities> {
  cached ??= (async () => {
    const memoryGb = (navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? null;
    const webcodecs = "VideoEncoder" in window && "VideoDecoder" in window;
    if (!webcodecs) return { webcodecs, h264720: false, h2641080: false, memoryGb, lowMemory: true };
    const { canEncodeVideo } = await import("mediabunny");
    const [h264720, h2641080] = await Promise.all([
      canEncodeVideo("avc", { width: 720, height: 1280 }),
      canEncodeVideo("avc", { width: 1080, height: 1920 }),
    ]);
    return { webcodecs, h264720, h2641080, memoryGb, lowMemory: memoryGb !== null && memoryGb <= 4 };
  })();
  return cached;
}

/**
 * Empêche l'écran de se mettre en veille pendant un long export (si le navigateur le permet).
 * Renvoie une fonction qui libère ce verrou.
 */
export function keepScreenAwake(): () => void {
  let lock: { release(): Promise<void> } | null = null;
  let released = false;
  const wakeLock = (navigator as Navigator & {
    wakeLock?: { request(type: "screen"): Promise<{ release(): Promise<void> }> };
  }).wakeLock;
  if (!wakeLock) return () => {};

  const acquire = () => {
    if (released || document.visibilityState !== "visible") return;
    wakeLock
      .request("screen")
      .then((l) => {
        if (released) void l.release();
        else lock = l;
      })
      .catch(() => {
        /* refusé (économie d'énergie…) : sans conséquence sur l'export */
      });
  };
  // Le verrou tombe quand l'onglet est caché : on le reprend au retour.
  const onVisible = () => document.visibilityState === "visible" && acquire();
  document.addEventListener("visibilitychange", onVisible);
  acquire();

  return () => {
    released = true;
    document.removeEventListener("visibilitychange", onVisible);
    void lock?.release().catch(() => {});
  };
}
