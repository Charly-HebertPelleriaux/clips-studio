/**
 * Notification du navigateur à la fin d'un export (Paramètres › Montage).
 * Seulement si l'utilisateur l'a demandé, l'a autorisée, et si l'onglet n'est pas sous ses yeux.
 */
import { t } from "@/i18n";
import { PRODUCT } from "@/config/product";
import { readPreferences } from "./preferences";

export const notificationsSupported = () => typeof window !== "undefined" && "Notification" in window;

export function notifyExportDone(fileName: string) {
  try {
    if (!notificationsSupported() || Notification.permission !== "granted") return;
    if (!readPreferences().notifyExport || document.visibilityState === "visible") return;
    const n = new Notification(t.settings.editing.notifyTitle, { body: fileName, tag: `${PRODUCT.fileSlug}-export` });
    n.onclick = () => {
      window.focus();
      n.close();
    };
  } catch {
    /* notifications indisponibles (navigateur, système) : sans conséquence */
  }
}
