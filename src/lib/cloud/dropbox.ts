/**
 * Import depuis Dropbox : sélecteur officiel de Dropbox (Dropbox Chooser).
 *
 * L'utilisateur choisit ses vidéos dans une fenêtre de Dropbox ; Dropbox nous donne pour
 * chacune un lien de téléchargement temporaire (4 heures), sans autre accès à son compte.
 */
import { CLOUD_ENV } from "./config";
import { CloudError, downloadFile, loadScript, untilAborted, type CloudItem } from "./download";
import { t } from "../../i18n";

const SERVICE = "Dropbox";

interface ChooserFile {
  name: string;
  link: string;
  bytes: number;
  isDir?: boolean;
}
interface DropboxWindow {
  Dropbox?: {
    isBrowserSupported(): boolean;
    choose(options: {
      success: (files: ChooserFile[]) => void;
      cancel?: () => void;
      linkType: "direct" | "preview";
      multiselect: boolean;
      extensions?: string[];
      folderselect?: boolean;
    }): void;
  };
}

/** Ouvre le sélecteur de Dropbox ; null si l'utilisateur renonce. */
export async function pickFromDropbox(signal: AbortSignal): Promise<CloudItem[] | null> {
  // Le script lit lui-même la clé de l'application dans ses attributs (id et data-app-key imposés).
  await untilAborted(
    loadScript("https://www.dropbox.com/static/api/2/dropins.js", SERVICE, {
      id: "dropboxjs",
      "data-app-key": CLOUD_ENV.dropboxAppKey,
    }),
    signal,
  );
  const dropbox = (window as unknown as DropboxWindow).Dropbox;
  if (!dropbox) throw new CloudError(t.cloud.scriptFailed(SERVICE));
  if (!dropbox.isBrowserSupported()) throw new CloudError(t.cloud.browserUnsupported(SERVICE));

  const files = await untilAborted(
    new Promise<ChooserFile[] | null>((resolve) =>
      dropbox.choose({
        // « direct » : lien vers le contenu du fichier, lisible par le navigateur (contrairement aux liens de partage).
        linkType: "direct",
        multiselect: true,
        extensions: ["video"],
        folderselect: false,
        success: (picked) => resolve(picked),
        cancel: () => resolve(null),
      }),
    ),
    signal,
  );
  if (!files?.length) return null;

  return files
    .filter((f) => !f.isDir)
    .map((f) => ({
      name: f.name,
      size: f.bytes,
      download: (signal, onProgress) => downloadFile(f.link, { name: f.name, type: "", size: f.bytes, signal, onProgress }),
    }));
}
