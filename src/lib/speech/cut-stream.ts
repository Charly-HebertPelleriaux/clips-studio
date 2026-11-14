/**
 * Coupes appliquées au son EN CONTINU, morceau par morceau (tel que le décodeur le fournit pendant
 * l'export) : les passages retirés disparaissent, ce qui suit avance d'autant, et chaque raccord
 * est un fondu enchaîné (lib/speech/junction.ts). Le résultat est identique, à l'échantillon près,
 * à `applyCuts` sur le son entier (tests/speech.test.ts).
 *
 * Instants : en échantillons depuis le début du clip, pour éviter toute dérive d'arrondi d'un
 * morceau à l'autre (un morceau qui suit le précédent à 2 échantillons près est considéré comme
 * contigu).
 */
import { crossfadeGains, EDGE_FADE, fadeFor, fadeInGain, fadeOutGain, type JunctionCut } from "./junction";

interface SampleCut {
  /** Début et fin de la partie retirée (échantillons depuis le début du clip). */
  a: number;
  b: number;
  /** Durée du fondu (échantillons). */
  fade: number;
  corr: number;
  /** Coupe au tout début / à la toute fin du clip. */
  head: boolean;
  tail: boolean;
  /** Fin du passage d'avant, qui s'efface pendant le fondu (un tableau par canal). */
  saved: Float32Array[] | null;
  /** Échantillons enregistrés dans `saved`. */
  filled: number;
  /** Retiré avant cette coupe (échantillons). */
  removedBefore: number;
}

export interface CutStream {
  /**
   * Morceau de son (`time` : instant du premier échantillon dans la vidéo source ; un tableau par
   * canal). Renvoie le son à garder et son instant dans le clip monté (0 = début du clip), ou null.
   */
  push(time: number, planes: Float32Array[]): CutOutput | null;
}

export interface CutOutput {
  /** Instant dans le clip monté (secondes, 0 = début du clip). */
  time: number;
  planes: Float32Array[];
  /** Morceau loin de toute coupe : rendu tel quel (seul son instant change). */
  untouched: boolean;
}

export function createCutStream(cuts: readonly JunctionCut[], clipStart: number, clipEnd: number, sampleRate: number, channels: number): CutStream {
  const idx = (t: number) => Math.round((t - clipStart) * sampleRate);
  const endIndex = idx(clipEnd);
  const edge = Math.max(1, Math.round(EDGE_FADE * sampleRate));
  const list: SampleCut[] = [];
  let removed = 0;
  cuts.forEach((c, i) => {
    const a = Math.max(0, idx(c.start));
    const b = Math.min(endIndex, idx(c.end));
    if (b <= a) return;
    const fade = Math.max(1, Math.round(fadeFor(c, cuts[i + 1]?.start ?? Infinity) * sampleRate));
    list.push({
      a,
      b,
      fade,
      corr: c.corr ?? 0,
      head: a === 0,
      tail: b >= endIndex,
      saved: null,
      filled: 0,
      removedBefore: removed,
    });
    removed += b - a;
  });

  let expected: number | null = null;

  /** Ce que devient l'échantillon g : gardé tel quel, retiré, ou mélangé. */
  const classify = (g: number): { cut: SampleCut | null; zone: "keep" | "save" | "drop" | "mix" | "fadein" | "tailout" } => {
    for (const c of list) {
      if (g < c.a) return { cut: null, zone: "keep" };
      if (g < c.b) {
        if (c.tail && g < c.a + edge) return { cut: c, zone: "tailout" };
        if (!c.head && !c.tail && g < c.a + c.fade) return { cut: c, zone: "save" };
        return { cut: c, zone: "drop" };
      }
      if (c.head && g < c.b + edge) return { cut: c, zone: "fadein" };
      if (!c.head && !c.tail && g < c.b + c.fade) return { cut: c, zone: "mix" };
    }
    return { cut: null, zone: "keep" };
  };
  const removedAt = (g: number) => {
    let r = 0;
    for (const c of list) {
      if (g <= c.a) break;
      r += Math.min(g, c.b) - c.a;
    }
    return r;
  };

  return {
    push(time, planes) {
      const n = planes[0]?.length ?? 0;
      if (!n) return null;
      let g0 = idx(time);
      if (expected !== null && Math.abs(g0 - expected) <= 2) g0 = expected;
      expected = g0 + n;
      // Loin de toute coupe : le morceau passe tel quel, simplement avancé.
      const g1 = g0 + n;
      const near = list.some((c) => g1 > c.a && g0 < c.b + Math.max(c.fade, edge));
      if (!near && g0 >= 0 && g1 <= endIndex) return { time: (g0 - removedAt(g0)) / sampleRate, planes, untouched: true };
      const out = planes.map(() => new Float32Array(n + edge));
      let count = 0;
      let firstOut: number | null = null;
      for (let i = 0; i < n; i++) {
        const g = g0 + i;
        if (g < 0 || g >= endIndex + edge) continue;
        const { cut, zone } = classify(g);
        if (zone === "drop") continue;
        if (zone === "save" && cut) {
          cut.saved ??= planes.map(() => new Float32Array(cut.fade));
          const k = g - cut.a;
          for (let ch = 0; ch < planes.length; ch++) cut.saved[ch][k] = planes[ch][i];
          cut.filled = Math.max(cut.filled, k + 1);
          continue;
        }
        let o = g - removedAt(g);
        if (zone === "tailout" && cut) o = cut.a - cut.removedBefore + (g - cut.a);
        if (g >= endIndex && zone !== "tailout") continue;
        firstOut ??= o;
        const at = o - firstOut;
        if (at < 0 || at >= out[0].length) continue;
        for (let ch = 0; ch < planes.length; ch++) {
          const x = planes[ch][i];
          let v = x;
          if (zone === "mix" && cut) {
            const k = g - cut.b;
            const [go, gi] = crossfadeGains((k + 0.5) / cut.fade, cut.corr);
            const prev = cut.saved && k < cut.filled ? cut.saved[ch][k] : 0;
            v = prev * go + x * gi;
          } else if (zone === "fadein" && cut) {
            v = x * fadeInGain((g - cut.b + 0.5) / edge);
          } else if (zone === "tailout" && cut) {
            v = x * fadeOutGain((g - cut.a + 0.5) / edge);
          }
          out[ch][at] = v;
        }
        count = Math.max(count, at + 1);
      }
      if (!count || firstOut === null) return null;
      void channels;
      return { time: firstOut / sampleRate, planes: out.map((p) => p.slice(0, count)), untouched: false };
    },
  };
}

/**
 * Applique toutes les coupes à un son complet (contrôle qualité, tests, banc d'essai) : même calcul
 * que l'export, en un seul morceau. `t0` : instant du premier échantillon ; le clip va de `t0` à la
 * fin du son. Mono : un seul tableau.
 */
export function applyCuts(data: Float32Array, sampleRate: number, t0: number, cuts: readonly JunctionCut[]): Float32Array {
  const stream = createCutStream(cuts, t0, t0 + data.length / sampleRate, sampleRate, 1);
  return stream.push(t0, [data])?.planes[0] ?? new Float32Array(0);
}
