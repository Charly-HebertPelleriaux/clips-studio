/**
 * Autorisation Google (bibliothèque officielle « Google Identity Services »), dans le navigateur.
 *
 * Méthode « jeton » : Google ouvre sa fenêtre, l'utilisateur choisit son compte et autorise
 * Clips Studio ; on reçoit un accès valable environ 1 h, gardé EN MÉMOIRE seulement (jamais
 * enregistré). Pas de code secret, pas de serveur. Après expiration, un clic suffit : Google
 * ne redemande pas l'autorisation déjà donnée.
 *
 * La bibliothèque n'est chargée qu'au premier clic sur « Connecter ».
 */
import { GOOGLE_CLIENT_ID, YOUTUBE_SCOPE } from "./youtube-account";

const SCRIPT_URL = "https://accounts.google.com/gsi/client";

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  scope?: string;
  error?: string;
  error_description?: string;
}

interface TokenClient {
  requestAccessToken: (overrides?: { prompt?: string }) => void;
}

interface GoogleOAuth2 {
  initTokenClient: (config: {
    client_id: string;
    scope: string;
    prompt?: string;
    include_granted_scopes?: boolean;
    callback: (response: TokenResponse) => void;
    error_callback?: (error: { type?: string; message?: string }) => void;
  }) => TokenClient;
  hasGrantedAllScopes: (response: TokenResponse, scope: string) => boolean;
  revoke: (token: string, done?: () => void) => void;
}

declare global {
  interface Window {
    google?: { accounts?: { oauth2?: GoogleOAuth2 } };
  }
}

export type GoogleAuthErrorKind =
  /** Fenêtre fermée avant la fin (ou « Accès bloqué » : adresse absente des utilisateurs de test). */
  | "closed"
  /** Fenêtre bloquée par le navigateur. */
  | "popup-blocked"
  /** L'utilisateur a refusé. */
  | "denied"
  /** Case YouTube décochée dans la fenêtre de Google. */
  | "scope"
  /** Bibliothèque de Google non chargée (hors connexion, bloqueur…). */
  | "unavailable"
  | "unknown";

export class GoogleAuthError extends Error {
  constructor(public kind: GoogleAuthErrorKind) {
    super(`google-auth:${kind}`);
    this.name = "GoogleAuthError";
  }
}

export interface GoogleAccess {
  token: string;
  /** Fin de validité (horodatage en ms), avec une marge d'une minute. */
  expiresAt: number;
}

/** Erreur renvoyée par Google dans la réponse → cas affiché (pur, testé). */
export function authErrorKind(error: string | undefined): GoogleAuthErrorKind {
  if (error === "access_denied") return "denied";
  if (error === "popup_closed") return "closed";
  if (error === "popup_failed_to_open") return "popup-blocked";
  return "unknown";
}

/** Durée de validité reçue → horodatage de fin, avec une marge d'une minute (pur, testé). */
export function expiryFrom(expiresIn: number | string | undefined, now: number): number {
  const seconds = Number(expiresIn);
  const valid = Number.isFinite(seconds) && seconds > 0 ? seconds : 3600;
  return now + Math.max(0, valid - 60) * 1000;
}

let loading: Promise<GoogleOAuth2> | null = null;

function loadLibrary(): Promise<GoogleOAuth2> {
  const ready = window.google?.accounts?.oauth2;
  if (ready) return Promise.resolve(ready);
  loading ??= new Promise<GoogleOAuth2>((resolve, reject) => {
    const script = document.createElement("script");
    script.src = SCRIPT_URL;
    script.async = true;
    script.onload = () => {
      const lib = window.google?.accounts?.oauth2;
      if (lib) resolve(lib);
      else reject(new GoogleAuthError("unavailable"));
    };
    script.onerror = () => reject(new GoogleAuthError("unavailable"));
    document.head.appendChild(script);
  }).catch((e) => {
    loading = null; // nouvel essai possible au prochain clic
    removeScript();
    throw e;
  });
  return loading;
}

function removeScript() {
  document.querySelectorAll(`script[src="${SCRIPT_URL}"]`).forEach((s) => s.remove());
}

/** Charge la bibliothèque à l'avance (survol du bouton), pour que la fenêtre s'ouvre sans délai. */
export function preloadGoogle(): void {
  if (typeof window !== "undefined") void loadLibrary().catch(() => undefined);
}

/**
 * Ouvre la fenêtre de Google et renvoie l'accès. À appeler directement depuis un clic,
 * sinon le navigateur bloque la fenêtre.
 * - `consent` : première connexion (choix du compte et autorisation) ;
 * - `refresh` : accès expiré ; Google ne redemande pas l'autorisation déjà donnée.
 */
export async function requestGoogleAccess(mode: "consent" | "refresh"): Promise<GoogleAccess> {
  const lib = await loadLibrary();
  return new Promise<GoogleAccess>((resolve, reject) => {
    const client = lib.initTokenClient({
      client_id: GOOGLE_CLIENT_ID,
      scope: YOUTUBE_SCOPE,
      include_granted_scopes: false,
      callback: (response) => {
        if (response.error || !response.access_token) {
          reject(new GoogleAuthError(authErrorKind(response.error)));
          return;
        }
        if (!lib.hasGrantedAllScopes(response, YOUTUBE_SCOPE)) {
          lib.revoke(response.access_token);
          reject(new GoogleAuthError("scope"));
          return;
        }
        resolve({ token: response.access_token, expiresAt: expiryFrom(response.expires_in, Date.now()) });
      },
      error_callback: (error) => {
        reject(new GoogleAuthError(error.type === "popup_failed_to_open" ? "popup-blocked" : error.type === "popup_closed" ? "closed" : "unknown"));
      },
    });
    client.requestAccessToken({ prompt: mode === "consent" ? "select_account consent" : "" });
  });
}

/** Retire l'autorisation chez Google (« Déconnecter ») ; sans effet si la bibliothèque manque. */
export async function revokeGoogleAccess(token: string): Promise<void> {
  try {
    const lib = await loadLibrary();
    await new Promise<void>((resolve) => lib.revoke(token, resolve));
  } catch {
    /* hors connexion : l'accès expirera de lui-même dans l'heure */
  }
}
