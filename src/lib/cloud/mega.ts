/**
 * Import depuis MEGA : on colle le lien de partage d'un fichier (mega.nz/file/…#clé).
 *
 * MEGA chiffre les fichiers : la clé est dans le lien (après « # ») et n'est jamais envoyée
 * à MEGA ni à nous. Le navigateur demande à MEGA l'adresse du fichier chiffré, le télécharge,
 * puis le déchiffre lui-même (AES-128, mode CTR) avec la clé du lien. Aucun compte ni réglage.
 *
 * Limites : liens de FICHIER seulement (pas de dossier) ; MEGA limite le volume téléchargeable
 * gratuitement (quelques Go par période de plusieurs heures).
 */
import { t } from "../../i18n";
import { cloudFetch, CloudError, downloadFile, httpError, type ChunkTransform, type CloudItem } from "./download";

const API = "https://g.api.mega.co.nz/cs";

// ---------- Lien (fonctions pures, testées) ----------

export type MegaLink = { handle: string; key: Uint8Array<ArrayBuffer> } | { error: "folder" | "invalid" };

export function base64urlDecode(text: string): Uint8Array<ArrayBuffer> {
  const b64 = text.replace(/-/g, "+").replace(/_/g, "/").replace(/,/g, "");
  const padded = b64 + "=".repeat((4 - (b64.length % 4)) % 4);
  const bin = atob(padded);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/** Le texte ressemble-t-il à un lien MEGA (pour un collage avec Ctrl+V) ? */
export const looksLikeMegaLink = (text: string) => /^\s*(https?:\/\/)?(www\.)?mega(\.co)?\.nz\//i.test(text);

/**
 * Lit un lien MEGA. Formes acceptées :
 * mega.nz/file/HANDLE#CLÉ, mega.nz/embed/HANDLE#CLÉ et l'ancienne mega.nz/#!HANDLE!CLÉ.
 */
export function parseMegaLink(text: string): MegaLink {
  let url: URL;
  try {
    const raw = text.trim();
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return { error: "invalid" };
  }
  if (!/^(www\.)?mega(\.co)?\.nz$/i.test(url.hostname)) return { error: "invalid" };

  const hash = decodeURIComponent(url.hash.slice(1));
  let handle = "";
  let key = "";
  const path = url.pathname.match(/^\/(file|embed)\/([\w-]+)\/?$/);
  if (path) {
    handle = path[2];
    key = hash.split(/[/?]/)[0];
  } else if (/^\/folder\//.test(url.pathname) || hash.startsWith("F!")) {
    return { error: "folder" };
  } else {
    const legacy = hash.match(/^!([\w-]+)!([\w,-]+)/);
    if (!legacy) return { error: "invalid" };
    handle = legacy[1];
    key = legacy[2];
  }
  if (!/^[\w-]{8}$/.test(handle) || !key) return { error: "invalid" };
  let bytes: Uint8Array<ArrayBuffer>;
  try {
    bytes = base64urlDecode(key);
  } catch {
    return { error: "invalid" };
  }
  if (bytes.length !== 32) return { error: "invalid" };
  return { handle, key: bytes };
}

/** Clé AES (les deux moitiés de la clé du lien combinées) et début du compteur. */
export function splitFileKey(key: Uint8Array): { aesKey: Uint8Array<ArrayBuffer>; nonce: Uint8Array<ArrayBuffer> } {
  const aesKey = new Uint8Array(16);
  for (let i = 0; i < 16; i++) aesKey[i] = key[i] ^ key[i + 16];
  return { aesKey, nonce: key.slice(16, 24) };
}

/** Compteur AES-CTR pour un octet de départ (multiple de 16) : début du compteur + numéro du bloc. */
export function ctrCounter(nonce: Uint8Array, byteOffset: number): Uint8Array<ArrayBuffer> {
  const counter = new Uint8Array(16);
  counter.set(nonce.subarray(0, 8), 0);
  let block = Math.floor(byteOffset / 16);
  for (let i = 15; i >= 8; i--) {
    counter[i] = block % 256;
    block = Math.floor(block / 256);
  }
  return counter;
}

const ZERO_IV = new Uint8Array(16);

/**
 * Déchiffre en AES-CBC sans remplissage (format de MEGA). WebCrypto exige un remplissage
 * standard : on ajoute un bloc calculé pour se déchiffrer en remplissage valide, puis retiré.
 */
async function aesCbcDecryptRaw(key: CryptoKey, data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
  if (data.length === 0 || data.length % 16 !== 0) throw new Error("Taille chiffrée invalide");
  const last = data.subarray(data.length - 16);
  const target = new Uint8Array(16);
  for (let i = 0; i < 16; i++) target[i] = 16 ^ last[i];
  const extra = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-CBC", iv: ZERO_IV }, key, target)).slice(0, 16);
  const full = new Uint8Array(data.length + 16);
  full.set(data);
  full.set(extra, data.length);
  return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CBC", iv: ZERO_IV }, key, full));
}

/** Attributs du fichier (dont son nom), chiffrés par MEGA avec la clé du lien ; null si la clé est fausse. */
export async function decryptAttributes(at: string, aesKey: Uint8Array<ArrayBuffer>): Promise<{ n?: string } | null> {
  const key = await crypto.subtle.importKey("raw", aesKey, "AES-CBC", false, ["encrypt", "decrypt"]);
  const text = new TextDecoder().decode(await aesCbcDecryptRaw(key, base64urlDecode(at))).replace(/\0+$/, "");
  if (!text.startsWith("MEGA{")) return null;
  try {
    return JSON.parse(text.slice(4)) as { n?: string };
  } catch {
    return null;
  }
}

/** Taille des paquets déchiffrés d'un coup (multiple de 16). */
const BATCH = 1024 * 1024;

/** Déchiffrement au fil du téléchargement (AES-128-CTR). */
export class MegaDecryptor implements ChunkTransform {
  private offset = 0;
  private parts: Uint8Array<ArrayBuffer>[] = [];
  private size = 0;
  private constructor(
    private readonly key: CryptoKey,
    private readonly nonce: Uint8Array,
  ) {}

  static async create(aesKey: Uint8Array<ArrayBuffer>, nonce: Uint8Array): Promise<MegaDecryptor> {
    const key = await crypto.subtle.importKey("raw", aesKey, "AES-CTR", false, ["decrypt"]);
    return new MegaDecryptor(key, nonce);
  }

  async push(chunk: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
    this.parts.push(chunk);
    this.size += chunk.byteLength;
    if (this.size < BATCH) return new Uint8Array(0);
    const data = this.take();
    const usable = data.length - (data.length % 16);
    if (usable < data.length) {
      this.parts = [data.slice(usable)];
      this.size = data.length - usable;
    }
    return this.run(data.subarray(0, usable));
  }

  async flush(): Promise<Uint8Array<ArrayBuffer>> {
    const data = this.take();
    return data.length ? this.run(data) : data;
  }

  private take(): Uint8Array<ArrayBuffer> {
    const data = new Uint8Array(this.size);
    let at = 0;
    for (const p of this.parts) {
      data.set(p, at);
      at += p.byteLength;
    }
    this.parts = [];
    this.size = 0;
    return data;
  }

  private async run(data: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>> {
    const counter = ctrCounter(this.nonce, this.offset);
    this.offset += data.length;
    return new Uint8Array(await crypto.subtle.decrypt({ name: "AES-CTR", counter, length: 64 }, this.key, data));
  }
}

// ---------- Service MEGA ----------

/** Codes d'erreur de MEGA (nombres négatifs) → message. */
export function megaErrorMessage(code: number): string {
  if (code === -9 || code === -2) return t.cloud.notFound;
  if (code === -16 || code === -11) return t.cloud.megaBlocked;
  if (code === -17 || code === -4) return t.cloud.quota;
  if (code === -3 || code === -18) return t.cloud.megaBusy;
  return t.cloud.failed(code);
}

interface MegaFileInfo {
  s?: number;
  at?: string;
  g?: string;
  e?: number;
}

/** Prépare le téléchargement d'un lien MEGA (vérifie le lien et lit le nom du fichier). */
export async function megaItemFromLink(text: string, signal: AbortSignal): Promise<CloudItem> {
  const link = parseMegaLink(text);
  if ("error" in link) throw new CloudError(link.error === "folder" ? t.cloud.megaFolder : t.cloud.megaInvalid);

  // Corps en texte simple : pas de requête préalable du navigateur (CORS), MEGA lit le JSON quand même.
  const res = await cloudFetch(`${API}?id=${Math.floor(Math.random() * 1e9)}`, {
    method: "POST",
    body: JSON.stringify([{ a: "g", g: 1, ssl: 2, p: link.handle }]),
    signal,
  });
  if (!res.ok) throw httpError(res.status);
  const json = (await res.json()) as unknown;
  const first = Array.isArray(json) ? json[0] : json;
  if (typeof first === "number") throw new CloudError(megaErrorMessage(first));
  const info = first as MegaFileInfo;
  if (typeof info.e === "number" && info.e < 0) throw new CloudError(megaErrorMessage(info.e));
  if (!info.g || typeof info.s !== "number" || !info.at) throw new CloudError(t.cloud.megaBusy);

  const { aesKey, nonce } = splitFileKey(link.key);
  const attributes = await decryptAttributes(info.at, aesKey).catch(() => null);
  if (!attributes) throw new CloudError(t.cloud.megaBadKey);
  const name = attributes.n || `mega-${link.handle}.mp4`;
  const url = info.g;
  const size = info.s;

  return {
    name,
    size,
    download: async (signal, onProgress) =>
      downloadFile(url, {
        name,
        type: "",
        size,
        signal,
        onProgress,
        transform: await MegaDecryptor.create(aesKey, nonce),
      }),
  };
}
