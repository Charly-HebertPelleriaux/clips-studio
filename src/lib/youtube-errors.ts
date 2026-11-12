/**
 * Texte affiché pour une erreur de connexion Google ou de l'API YouTube (pur, testé).
 * Les textes suivent la langue choisie.
 */
import { t } from "../i18n";
import { GoogleAuthError } from "./google-identity";
import { YouTubeApiError } from "./youtube-account";

export function youtubeErrorMessage(e: unknown): string {
  const tx = t.youtube.errors;
  if (e instanceof GoogleAuthError) {
    return {
      closed: tx.closed,
      "popup-blocked": tx.popupBlocked,
      denied: tx.denied,
      scope: tx.scope,
      unavailable: tx.unavailable,
      unknown: tx.unknown,
    }[e.kind];
  }
  if (e instanceof YouTubeApiError) {
    return {
      unauthorized: tx.expired,
      quota: tx.quota,
      scope: tx.scope,
      forbidden: tx.forbidden,
      "no-channel": tx.noChannel,
      network: tx.network,
    }[e.kind];
  }
  return tx.unknown;
}
