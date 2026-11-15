/**
 * Poids du réseau Real-ESRGAN compact (realesr-general-x4v3, licence BSD-3, Xintao Wang et al.)
 * et de sa variante débruiteuse (realesr-general-wdn-x4v3), en demi-précision dans
 * public/models/realesr-general-x4v3.f16.bin (4,9 Mo, chargé seulement quand l'IA sert).
 *
 * Format : « CSR1 », nombre de modèles (u32), nombre de valeurs par modèle (u32), puis les modèles
 * l'un après l'autre (f16), déjà rangés pour les shaders (voir bench/upscale/export_weights.py).
 */
import type { NetWeights } from "./gpu";
import { f16 } from "./half";

export const WEIGHTS_URL = "/models/realesr-general-x4v3.f16.bin";
const EXPECTED = 1_213_872;

let raw: Promise<Uint16Array[]> | null = null;

function load(): Promise<Uint16Array[]> {
  raw ??= (async () => {
    const res = await fetch(WEIGHTS_URL, { cache: "force-cache" });
    if (!res.ok) throw new Error(`Modèle introuvable (${res.status}).`);
    return parseWeights(await res.arrayBuffer());
  })().catch((e) => {
    raw = null;
    throw e;
  });
  return raw;
}

export function parseWeights(buf: ArrayBuffer): Uint16Array[] {
  const dv = new DataView(buf);
  const magic = String.fromCharCode(dv.getUint8(0), dv.getUint8(1), dv.getUint8(2), dv.getUint8(3));
  const models = dv.getUint32(4, true);
  const n = dv.getUint32(8, true);
  if (magic !== "CSR1" || n !== EXPECTED || buf.byteLength !== 12 + models * n * 2) throw new Error("Fichier du modèle invalide.");
  return Array.from({ length: models }, (_, i) => new Uint16Array(buf, 12 + i * n * 2, n));
}

/**
 * Poids prêts pour la carte : mélange (interpolation des réseaux) entre le modèle standard (1) et
 * le modèle débruiteur (0), comme l'option « denoise strength » officielle de Real-ESRGAN.
 */
export async function loadWeights(denoise: number): Promise<NetWeights> {
  const [g, d] = await load();
  return { data: mixWeights(g, d, denoise) };
}

export function mixWeights(g: Uint16Array, d: Uint16Array, alpha: number): Float32Array {
  const a = Math.min(1, Math.max(0, alpha));
  const out = new Float32Array(g.length);
  for (let i = 0; i < g.length; i++) out[i] = a * f16(g[i]) + (1 - a) * f16(d[i]);
  return out;
}
