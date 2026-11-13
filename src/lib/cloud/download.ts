/**
 * Téléchargement d'une vidéo choisie dans un drive, directement dans le navigateur.
 *
 * Rien ne passe par nos serveurs : le navigateur lit le fichier chez le service (Google Drive,
 * OneDrive, Dropbox, MEGA) et en fait un « File », comme une vidéo choisie sur l'ordinateur.
 * Le fichier est assemblé par morceaux (Blob) : le navigateur peut les garder sur le disque
 * plutôt qu'en mémoire.
 */
import { t } from "../../i18n";
import { VIDEO_EXTENSIONS } from "../video-files";

/** Taille maximale d'une vidéo importée depuis un drive (au-delà, mieux vaut la télécharger soi-même). */
export const MAX_CLOUD_BYTES = 4 * 1024 ** 3;

/** Erreur prévue, dont le message s'affiche tel quel sous le bouton d'import. */
export class CloudError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CloudError";
  }
}

export type ProgressFn = (received: number, total?: number) => void;

/** Vidéo choisie dans un drive, pas encore téléchargée. */
export interface CloudItem {
  /** Nom affiché pendant le téléchargement (le vrai nom peut n'être connu qu'après). */
  name?: string;
  size?: number;
  download(signal: AbortSignal, onProgress: ProgressFn): Promise<File>;
}

const TYPES: Record<string, string> = {
  mp4: "video/mp4",
  m4v: "video/x-m4v",
  mov: "video/quicktime",
  webm: "video/webm",
  mkv: "video/x-matroska",
};

/** Type du fichier : celui donné par le service s'il s'agit d'une vidéo, sinon d'après l'extension. */
export function videoType(name: string, mimeType?: string): string {
  if (mimeType?.startsWith("video/")) return mimeType;
  const ext = name.split(".").pop()?.toLowerCase() ?? "";
  return (VIDEO_EXTENSIONS as readonly string[]).includes(ext) ? TYPES[ext] : (mimeType ?? "");
}

export const isAbort = (e: unknown) => (e as { name?: string } | null)?.name === "AbortError";

export function tooLarge(): CloudError {
  // « 4 Go » (et non « 4,0 Go ») : la limite est un nombre rond.
  return new CloudError(t.cloud.tooLarge(`${MAX_CLOUD_BYTES / 1024 ** 3} ${t.units.bytes[3]}`));
}

/** Message d'une réponse HTTP en erreur. */
export function httpError(status: number): CloudError {
  if (status === 401 || status === 403) return new CloudError(t.cloud.accessDenied);
  if (status === 404 || status === 410) return new CloudError(t.cloud.notFound);
  if (status === 429 || status === 509) return new CloudError(t.cloud.quota);
  return new CloudError(t.cloud.failed(status));
}

/** fetch qui transforme une coupure réseau en message lisible (l'annulation passe telle quelle). */
export async function cloudFetch(url: string, init: RequestInit = {}): Promise<Response> {
  try {
    return await fetch(url, init);
  } catch (e) {
    if (isAbort(e)) throw e;
    console.error(e);
    throw new CloudError(t.cloud.network);
  }
}

/** Transforme les morceaux reçus avant de les garder (déchiffrement MEGA). */
export interface ChunkTransform {
  push(chunk: Uint8Array<ArrayBuffer>): Promise<Uint8Array<ArrayBuffer>>;
  flush(): Promise<Uint8Array<ArrayBuffer>>;
}

/** Au-delà, les morceaux reçus sont regroupés en un Blob (que le navigateur peut ranger sur le disque). */
const GROUP_BYTES = 32 * 1024 * 1024;
/** Intervalle minimal entre deux annonces de progression (évite de redessiner la page à chaque morceau). */
const PROGRESS_MS = 150;

/**
 * Télécharge une adresse et en fait un fichier vidéo.
 * `size` : taille annoncée par le service (sinon, celle de la réponse si elle est connue).
 */
export async function downloadFile(
  url: string,
  opts: {
    name: string;
    type: string;
    lastModified?: number;
    size?: number;
    headers?: Record<string, string>;
    signal: AbortSignal;
    onProgress: ProgressFn;
    transform?: ChunkTransform;
  },
): Promise<File> {
  if (opts.size !== undefined && opts.size > MAX_CLOUD_BYTES) throw tooLarge();
  const res = await cloudFetch(url, { headers: opts.headers, signal: opts.signal });
  if (!res.ok) throw httpError(res.status);

  const announced = Number(res.headers.get("content-length")) || undefined;
  const total = opts.size ?? announced;
  if (total !== undefined && total > MAX_CLOUD_BYTES) {
    void res.body?.cancel();
    throw tooLarge();
  }

  const groups: Blob[] = [];
  let pending: Uint8Array<ArrayBuffer>[] = [];
  let pendingBytes = 0;
  const keep = (bytes: Uint8Array<ArrayBuffer>) => {
    if (bytes.byteLength === 0) return;
    pending.push(bytes);
    pendingBytes += bytes.byteLength;
    if (pendingBytes >= GROUP_BYTES) {
      groups.push(new Blob(pending));
      pending = [];
      pendingBytes = 0;
    }
  };

  let received = 0;
  let lastTick = 0;
  try {
    if (!res.body) {
      const all = new Uint8Array(await res.arrayBuffer());
      received = all.byteLength;
      keep(opts.transform ? await opts.transform.push(all) : all);
    } else {
      const reader = res.body.getReader();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > MAX_CLOUD_BYTES) {
          void reader.cancel();
          throw tooLarge();
        }
        const chunk = value as Uint8Array<ArrayBuffer>;
        keep(opts.transform ? await opts.transform.push(chunk) : chunk);
        const now = Date.now();
        if (now - lastTick >= PROGRESS_MS) {
          lastTick = now;
          opts.onProgress(received, total);
        }
      }
    }
    if (opts.transform) keep(await opts.transform.flush());
  } catch (e) {
    if (isAbort(e) || e instanceof CloudError) throw e;
    console.error(e);
    throw new CloudError(t.cloud.network);
  }
  opts.onProgress(received, total);
  // Réponse plus courte qu'annoncé : la connexion a été coupée en route.
  if (announced !== undefined && received < announced) throw new CloudError(t.cloud.network);

  groups.push(new Blob(pending));
  return new File(groups, opts.name, { type: videoType(opts.name, opts.type), lastModified: opts.lastModified ?? 0 });
}

// ---------- Scripts des services (chargés au premier usage seulement) ----------

const scripts = new Map<string, Promise<void>>();

/** Charge un script externe une seule fois (Google, Dropbox). */
export function loadScript(src: string, service: string, attributes: Record<string, string> = {}): Promise<void> {
  let pending = scripts.get(src);
  if (!pending) {
    pending = new Promise<void>((resolve, reject) => {
      const el = document.createElement("script");
      for (const [k, v] of Object.entries(attributes)) el.setAttribute(k, v);
      el.src = src;
      el.async = true;
      el.onload = () => resolve();
      el.onerror = () => {
        scripts.delete(src);
        el.remove();
        reject(new CloudError(t.cloud.scriptFailed(service)));
      };
      document.head.appendChild(el);
    });
    scripts.set(src, pending);
  }
  return pending;
}

/** Attend une promesse, ou s'arrête dès que l'utilisateur annule. */
export function untilAborted<T>(promise: Promise<T>, signal: AbortSignal): Promise<T> {
  if (signal.aborted) return Promise.reject(new DOMException("Annulé", "AbortError"));
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Annulé", "AbortError"));
    signal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (v) => {
        signal.removeEventListener("abort", onAbort);
        resolve(v);
      },
      (e) => {
        signal.removeEventListener("abort", onAbort);
        reject(e);
      },
    );
  });
}
