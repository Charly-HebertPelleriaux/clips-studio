/**
 * Import de vidéos depuis un drive (menu « + » de l'accueil).
 *
 * Chaque service ouvre son propre sélecteur officiel ; la vidéo choisie est ensuite
 * téléchargée par le navigateur et ajoutée comme un fichier de l'ordinateur.
 * Voir config.ts pour les réglages, et le README (« Import depuis un drive ») pour les créer.
 */
import { pickFromDropbox } from "./dropbox";
import { pickFromGoogleDrive } from "./google-drive";
import { pickFromOneDrive } from "./onedrive";
import type { CloudProviderId } from "./config";
import type { CloudItem } from "./download";

export { CLOUD_PROVIDERS, isCloudReady, missingSettings, providerLabel, type CloudProviderId } from "./config";
export { CloudError, isAbort, MAX_CLOUD_BYTES, type CloudItem } from "./download";
export { looksLikeMegaLink, megaItemFromLink } from "./mega";

/**
 * Ouvre le sélecteur d'un service ; null si l'utilisateur renonce.
 * À appeler directement dans le clic : certains services ouvrent une fenêtre tout de suite.
 * `onSignIn` : appelé quand une fenêtre de connexion vient de s'ouvrir.
 */
export function pickFromCloud(
  id: Exclude<CloudProviderId, "mega">,
  signal: AbortSignal,
  onSignIn?: () => void,
): Promise<CloudItem[] | null> {
  if (id === "google") return pickFromGoogleDrive(signal);
  if (id === "onedrive") return pickFromOneDrive(signal, onSignIn);
  return pickFromDropbox(signal);
}
