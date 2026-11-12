import { t } from "../i18n";
/**
 * Fichiers vidéo ajoutés par l'utilisateur : tri, doublons, dossiers.
 *
 * isVideoFile, fileKey et mergeFiles sont « pures » (testées dans tests/video-files.test.ts).
 * collectDroppedFiles lit le contenu d'un glisser-déposer, dossiers compris.
 */

export const VIDEO_EXTENSIONS = ["mp4", "mov", "m4v", "webm", "mkv"] as const;

/** Valeur de l'attribut accept des sélecteurs de fichiers. */
export const VIDEO_ACCEPT = `video/*,${VIDEO_EXTENSIONS.map((e) => `.${e}`).join(",")}`;

/** Nombre maximal de vidéos par analyse (au-delà, le navigateur risque de saturer). */
export const MAX_FILES = 20;

interface FileLike {
  name: string;
  size: number;
  type: string;
  lastModified: number;
}

export function isVideoFile(file: Pick<FileLike, "name" | "type">): boolean {
  if (file.type.startsWith("video/")) return true;
  const ext = file.name.split(".").pop()?.toLowerCase() ?? "";
  return (VIDEO_EXTENSIONS as readonly string[]).includes(ext);
}

/** Identifie un fichier pour repérer les doublons (même nom, même taille, même date). */
export function fileKey(file: Pick<FileLike, "name" | "size" | "lastModified">): string {
  return `${file.name}|${file.size}|${file.lastModified}`;
}

/** Ajoute des fichiers à une liste en écartant les non-vidéos, les doublons et le surplus. */
export function mergeFiles<T extends FileLike>(
  existing: T[],
  incoming: T[],
  max = MAX_FILES,
): { files: T[]; added: number; duplicates: number; notVideo: number; overflow: number } {
  const files = [...existing];
  const keys = new Set(existing.map(fileKey));
  let added = 0;
  let duplicates = 0;
  let notVideo = 0;
  let overflow = 0;
  for (const file of incoming) {
    if (!isVideoFile(file)) notVideo++;
    else if (keys.has(fileKey(file))) duplicates++;
    else if (files.length >= max) overflow++;
    else {
      files.push(file);
      keys.add(fileKey(file));
      added++;
    }
  }
  return { files, added, duplicates, notVideo, overflow };
}

/** Taille lisible : 850 Ko, 1,2 Go… */
export function formatBytes(bytes: number): string {
  const units = t.units.bytes;
  let value = bytes;
  let i = 0;
  while (value >= 1024 && i < units.length - 1) {
    value /= 1024;
    i++;
  }
  const digits = i === 0 || value >= 100 ? 0 : 1;
  return `${value.toFixed(digits).replace(".", t.units.decimal)} ${units[i]}`;
}

// ---------- Glisser-déposer (dossiers compris) ----------

function readEntry(entry: FileSystemEntry, out: File[], depth: number): Promise<void> {
  if (entry.isFile) {
    return new Promise((resolve) =>
      (entry as FileSystemFileEntry).file(
        (f) => {
          out.push(f);
          resolve();
        },
        () => resolve(),
      ),
    );
  }
  if (entry.isDirectory && depth < 5) {
    const reader = (entry as FileSystemDirectoryEntry).createReader();
    return new Promise((resolve) => {
      const batch = () =>
        reader.readEntries(
          async (entries) => {
            if (entries.length === 0) return resolve();
            for (const e of entries) await readEntry(e, out, depth + 1);
            batch(); // readEntries renvoie les fichiers par paquets
          },
          () => resolve(),
        );
      batch();
    });
  }
  return Promise.resolve();
}

/** Fichiers d'un glisser-déposer ; les dossiers sont parcourus (5 niveaux maximum). */
export async function collectDroppedFiles(data: DataTransfer): Promise<File[]> {
  const entries = Array.from(data.items ?? [])
    .filter((item) => item.kind === "file")
    .map((item) => item.webkitGetAsEntry?.() ?? null);
  if (entries.length === 0 || entries.some((e) => e === null)) {
    return Array.from(data.files); // navigateur sans prise en charge des dossiers
  }
  const out: File[] = [];
  for (const entry of entries) await readEntry(entry as FileSystemEntry, out, 0);
  return out;
}
