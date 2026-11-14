/**
 * Contrôle qualité de chaque coupe, AVANT de la garder :
 * - aucune parole retirée : chaque trame retirée est calme (ou fait partie de l'hésitation à
 *   retirer), avec une marge autour des mots (fin de consonne, résonance de la pièce) ;
 * - les deux bords de la coupe tombent dans un moment calme ;
 * - même ambiance de part et d'autre (niveau et couleur du bruit de fond), sinon fondu plus
 *   long, ou coupe annulée si la différence s'entendrait ;
 * - raccord rendu exactement comme à l'export (lib/speech/junction.ts) puis écouté par le calcul :
 *   pas de clic (pic d'aigus soudain), pas de trou ni de saut de volume.
 * Une coupe douteuse est raccourcie ou annulée : mieux vaut un silence un peu long qu'un défaut.
 *
 * Fonctions pures (tests/speech.test.ts).
 */
import { frameAt, quietLevel, quietProfile, type AudioAnalysis } from "./acoustics";
import { DEFAULT_FADE, LONG_FADE, renderJunction } from "./junction";

export interface Pcm {
  /** Son mono, échantillons entre -1 et 1. */
  data: Float32Array;
  sampleRate: number;
  /** Instant (vidéo source) du premier échantillon. */
  start: number;
}

export interface CheckedCut {
  start: number;
  end: number;
  fade: number;
  /** Ressemblance des deux sons au raccord (lib/speech/junction.ts, crossfadeGains). */
  corr: number;
}

export type QualityVerdict = { ok: true; cut: CheckedCut } | { ok: false; reason: string };

/** Énergie des aigus (> 2 kHz environ) d'un son, par fenêtres de `win` échantillons (racine carrée). */
function highFrequencyEnvelope(x: Float32Array, win: number): Float32Array {
  // Différence d'échantillons successifs : filtre passe-haut simple, très sensible aux clics.
  const n = Math.floor((x.length - 1) / win);
  const out = new Float32Array(n);
  for (let w = 0; w < n; w++) {
    let e = 0;
    for (let i = w * win + 1; i <= (w + 1) * win; i++) {
      const d = x[i] - x[i - 1];
      e += d * d;
    }
    out[w] = Math.sqrt(e / win);
  }
  return out;
}

/**
 * Cale la fin de la coupe (à quelques millisecondes près) pour que les deux sons superposés au
 * raccord soient le plus semblables possible, comme un monteur qui aligne les phases : un son
 * périodique (ronflement, ventilation, résonance) continue alors sans creux ni battement.
 * `early` / `late` : décalage permis (secondes) vers l'avant / vers l'arrière.
 */
export function alignJunction(pcm: Pcm, cutStart: number, cutEnd: number, fade: number, early = 0.01, late = 0.005): { end: number; corr: number } {
  const sr = pcm.sampleRate;
  const x = pcm.data;
  const ia = Math.round((cutStart - pcm.start) * sr);
  const ib = Math.round((cutEnd - pcm.start) * sr);
  const n = Math.max(8, Math.round(fade * sr));
  if (ia < 0 || ia + n > x.length) return { end: cutEnd, corr: 0 };
  let saa = 0;
  for (let i = 0; i < n; i++) saa += x[ia + i] * x[ia + i];
  let best = -Infinity;
  let bestShift = 0;
  const from = -Math.round(early * sr);
  const to = Math.round(late * sr);
  for (let d = from; d <= to; d++) {
    const b = ib + d;
    if (b < 0 || b + n > x.length || b <= ia + n) continue;
    let sab = 0;
    let sbb = 0;
    for (let i = 0; i < n; i++) {
      sab += x[ia + i] * x[b + i];
      sbb += x[b + i] * x[b + i];
    }
    const r = sab / Math.sqrt(Math.max(1e-20, saa * sbb));
    // Petite préférence pour ne pas bouger (bruit sans période : aucun décalage n'aide vraiment).
    const score = r - Math.abs(d) / (sr * 0.2);
    if (score > best) {
      best = score;
      bestShift = d;
    }
  }
  if (best === -Infinity) return { end: cutEnd, corr: 0 };
  const b = ib + bestShift;
  let sab = 0;
  let sbb = 0;
  for (let i = 0; i < n; i++) {
    sab += x[ia + i] * x[b + i];
    sbb += x[b + i] * x[b + i];
  }
  const corr = sab / Math.sqrt(Math.max(1e-20, saa * sbb));
  return { end: pcm.start + b / sr, corr: Math.round(Math.max(-0.5, Math.min(1, corr)) * 100) / 100 };
}

/**
 * Le raccord s'entend-il ? Compare les aigus autour du raccord à ceux du son d'origine juste avant
 * et juste après (même endroit, sans coupe). Renvoie le rapport (1 = rien de plus que d'habitude).
 */
export function junctionArtifact(pcm: Pcm, cutStart: number, cutEnd: number, fade: number, corr = 0): number {
  const sr = pcm.sampleRate;
  const win = Math.max(8, Math.round(0.002 * sr));
  const { audio, junction } = renderJunction(pcm.data, sr, pcm.start, cutStart, cutEnd, fade, 0.06, 0.06, corr);
  const env = highFrequencyEnvelope(audio, win);
  const j0 = Math.floor((junction - 0.004 * sr) / win);
  const j1 = Math.ceil((junction + fade * sr + 0.004 * sr) / win);
  let peak = 0;
  for (let w = Math.max(0, j0); w < Math.min(env.length, j1); w++) peak = Math.max(peak, env[w]);
  // Référence : le son d'origine autour des deux bords (sans coupe).
  const ref: number[] = [];
  for (const t of [cutStart, cutEnd]) {
    const { audio: around } = renderJunction(pcm.data, sr, pcm.start, t, t, 0.001, 0.06, 0.06);
    const e = highFrequencyEnvelope(around, win);
    for (const v of e) ref.push(v);
  }
  ref.sort((a, b) => a - b);
  const typical = ref[Math.floor(ref.length * 0.9)] ?? 0;
  return peak / Math.max(typical, 1e-6);
}

/**
 * Vérifie une coupe. `allowed(k)` : la trame k peut-elle être retirée (calme, ou hésitation à
 * retirer) ? `guardBefore` / `guardAfter` : marges à garder autour de la parole voisine.
 */
export function checkCut(
  a: AudioAnalysis,
  pcm: Pcm | null,
  cut: { start: number; end: number },
  allowed: (k: number) => boolean,
): QualityVerdict {
  const f = a.frames;
  const k0 = frameAt(a, cut.start);
  const k1 = frameAt(a, cut.end - 1e-6);
  for (let k = k0; k <= k1; k++) if (!allowed(k)) return { ok: false, reason: "parole ou son à garder dans la partie retirée" };
  // Bords dans le calme (la trame de chaque côté aussi).
  for (const k of [k0 - 1, k0, k1, k1 + 1]) {
    if (k < 0 || k >= f.count) continue;
    if (!a.quiet[k] && !allowed(k)) return { ok: false, reason: "bord de coupe hors d'un moment calme" };
  }
  // Ambiance de part et d'autre : niveau et couleur du bruit de fond.
  let fade = DEFAULT_FADE;
  const before = quietLevel(a, cut.start - 0.15, cut.start + 0.02);
  const after = quietLevel(a, cut.end - 0.02, cut.end + 0.15);
  if (before !== null && after !== null) {
    const gap = Math.abs(before - after);
    if (gap > 9) return { ok: false, reason: "ambiance trop différente de part et d'autre" };
    if (gap > 3.5) fade = LONG_FADE;
  }
  const pb = quietProfile(a, cut.start - 0.2, cut.start + 0.02);
  const pa = quietProfile(a, cut.end - 0.02, cut.end + 0.2);
  if (pb && pa) {
    const shape = pb.reduce((s, v, i) => s + Math.abs(v - (before ?? 0) - (pa[i] - (after ?? 0))), 0) / pb.length;
    if (shape > 9) return { ok: false, reason: "couleur du bruit de fond trop différente" };
    if (shape > 4.5) fade = LONG_FADE;
  }
  // Le fondu déborde sur la partie retirée (après le début de coupe) et adoucit le début de la
  // partie gardée (après la fin de coupe) : les deux doivent être calmes sur toute sa durée.
  const calmRun = (from: number) => {
    let k = from;
    while (k < f.count && (a.quiet[k] || (allowed(k) && k <= k1 && !a.events.some((e) => e.kind === "speech" && e.from <= k && e.to > k)))) k++;
    return (k - from) * f.hop;
  };
  fade = Math.min(fade, (cut.end - cut.start) / 2, Math.max(0.005, calmRun(k0)), Math.max(0.005, calmRun(k1 + 1) + f.hop / 2));
  let end = cut.end;
  let corr = 0;
  if (pcm) {
    // Raccord calé sur la plus grande ressemblance des deux sons (sans entamer les marges).
    const aligned = alignJunction(pcm, cut.start, cut.end, fade);
    end = aligned.end;
    corr = aligned.corr;
    let ratio = junctionArtifact(pcm, cut.start, end, fade, corr);
    if (ratio > 2.5 && fade < LONG_FADE) {
      const longer = Math.min(LONG_FADE, (end - cut.start) / 2, Math.max(0.005, calmRun(k0)));
      if (longer > fade) {
        const again = alignJunction(pcm, cut.start, cut.end, longer);
        const r2 = junctionArtifact(pcm, cut.start, again.end, longer, again.corr);
        if (r2 < ratio) {
          ratio = r2;
          fade = longer;
          end = again.end;
          corr = again.corr;
        }
      }
    }
    if (ratio > 2.5) return { ok: false, reason: "raccord audible (clic)" };
  }
  return { ok: true, cut: { start: cut.start, end: Math.round(end * 10000) / 10000, fade: Math.round(fade * 1000) / 1000, corr } };
}
