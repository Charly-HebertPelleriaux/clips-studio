/**
 * Poids du réseau Real-ESRGAN compact (realesr-general-x4v3, licence BSD-3, Xintao Wang et al.)
 * et de sa variante débruiteuse (realesr-general-wdn-x4v3), en demi-précision (4,9 Mo, chargés
 * seulement quand l'IA sert).
 *
 * L'amélioration par IA fait partie des offres Pro et Ultra : le fichier n'est PAS publié avec le
 * site. Il est servi par Supabase Storage (dossier privé « modeles »), uniquement aux comptes dont
 * l'offre l'inclut (règle de la base, migration 20261115120000). En développement (npm run dev),
 * la copie locale public/models/ est utilisée si elle existe ; scripts/nettoyer-build.mjs la retire
 * du site construit.
 *
 * Format : « CSR1 », nombre de modèles (u32), nombre de valeurs par modèle (u32), puis les modèles
 * l'un après l'autre (f16), déjà rangés pour les shaders (voir bench/upscale/export_weights.py).
 */
import { functionHeaders, SUPABASE_URL } from "../ai/config";
import type { NetWeights } from "./gpu";
import { f16 } from "./half";

export const WEIGHTS_FILE = "realesr-general-x4v3.f16.bin";
/** Copie locale, en développement seulement. */
export const WEIGHTS_URL = `/models/${WEIGHTS_FILE}`;
/** Fichier servi aux offres qui incluent l'IA (jeton du compte obligatoire). */
export const weightsStorageUrl = () => `${SUPABASE_URL}/storage/v1/object/authenticated/modeles/${WEIGHTS_FILE}`;
const EXPECTED = 1_213_872;

/** Le modèle n'est pas servi à ce compte (offre sans IA, ou fichier pas encore déposé dans Storage). */
export class WeightsUnavailableError extends Error {}

let raw: Promise<Uint16Array[]> | null = null;

async function download(): Promise<ArrayBuffer> {
  if (process.env.NODE_ENV !== "production") {
    const local = await fetch(WEIGHTS_URL, { cache: "force-cache" }).catch(() => null);
    if (local?.ok) return local.arrayBuffer();
  }
  const headers = await functionHeaders();
  if (!SUPABASE_URL || !headers.Authorization) throw new WeightsUnavailableError("Modèle d'IA réservé aux comptes Pro et Ultra.");
  const res = await fetch(weightsStorageUrl(), { headers });
  // Storage répond 400/404 (« introuvable ») quand la règle d'accès refuse : offre sans IA.
  if ([400, 401, 403, 404].includes(res.status)) throw new WeightsUnavailableError(`Modèle d'IA non servi à ce compte (${res.status}).`);
  if (!res.ok) throw new Error(`Modèle introuvable (${res.status}).`);
  return res.arrayBuffer();
}

function load(): Promise<Uint16Array[]> {
  raw ??= download()
    .then(parseWeights)
    .catch((e) => {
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
