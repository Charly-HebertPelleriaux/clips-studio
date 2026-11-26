/**
 * Formate une durée en secondes : « 1:05.3 » ou « 1:02:05.3 » au-delà d'une heure.
 */
export function formatTime(seconds: number, withTenths = true): string {
  if (!Number.isFinite(seconds) || seconds < 0) seconds = 0;
  const totalTenths = Math.round(seconds * 10);
  const tenths = totalTenths % 10;
  const totalSeconds = Math.floor(totalTenths / 10);
  const s = totalSeconds % 60;
  const m = Math.floor(totalSeconds / 60) % 60;
  const h = Math.floor(totalSeconds / 3600);
  const ss = String(s).padStart(2, "0");
  const base = h > 0 ? `${h}:${String(m).padStart(2, "0")}:${ss}` : `${m}:${ss}`;
  return withTenths ? `${base}.${tenths}` : base;
}

/**
 * Lit une durée tapée par l'utilisateur : « 75 », « 1:15 », « 1:15.5 », « 0:01:15 ».
 * Renvoie `null` si le texte n'est pas une durée valide.
 */
export function parseTime(text: string): number | null {
  const cleaned = text.trim().replace(",", ".");
  if (!/^\d+(:\d{1,2}){0,2}(\.\d+)?$/.test(cleaned)) return null;
  const parts = cleaned.split(":");
  const last = Number(parts.pop());
  if (parts.some((p, i) => i > 0 && Number(p) >= 60)) return null;
  if (parts.length > 0 && last >= 60) return null;
  let total = last;
  let factor = 60;
  for (let i = parts.length - 1; i >= 0; i--) {
    total += Number(parts[i]) * factor;
    factor *= 60;
  }
  return total;
}

/**
 * Temps restant (s) d'une étape, d'après sa vitesse depuis son début.
 * null tant que la mesure n'est pas fiable (début d'étape) ou une fois l'étape finie.
 */
export function remainingTime(elapsed: number, progress: number): number | null {
  if (elapsed < 3 || progress < 0.05 || progress >= 1) return null;
  return (elapsed * (1 - progress)) / progress;
}
