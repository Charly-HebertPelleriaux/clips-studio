/**
 * Petits outils d'attente et de progression (sans dépendance : testés dans tests/async.test.ts).
 */

/**
 * Attend `ms` millisecondes ; s'arrête tout de suite si `signal` est annulé (avant ou pendant
 * l'attente), en rejetant l'erreur fabriquée par `onAbort`. L'écouteur d'annulation est retiré
 * à la fin de l'attente : les nouveaux essais successifs n'en accumulent pas.
 */
export function abortableSleep(ms: number, signal: AbortSignal | undefined, onAbort: () => Error): Promise<void> {
  return new Promise<void>((resolve, reject) => {
    if (signal?.aborted) {
      reject(onAbort());
      return;
    }
    const abort = () => {
      clearTimeout(timer);
      reject(onAbort());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener("abort", abort);
      resolve();
    }, ms);
    signal?.addEventListener("abort", abort, { once: true });
  });
}

/**
 * Ne transmet une progression (0 à 1) que lorsqu'elle change d'au moins un pour-cent.
 * Les moteurs vidéo la signalent des dizaines de fois par seconde : redessiner l'écran à chaque
 * fois ralentit fortement le traitement (constaté : extraction du son de 4 s à 30 s).
 */
export function perPercent(onProgress: (progress: number) => void): (progress: number) => void {
  let last = -1;
  return (progress) => {
    const pct = Math.floor(Math.min(1, Math.max(0, progress)) * 100);
    if (pct === last) return;
    last = pct;
    onProgress(progress);
  };
}
