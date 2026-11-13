/**
 * Import depuis OneDrive (comptes Microsoft personnels) : sélecteur officiel de Microsoft
 * (« File Picker v8 »).
 *
 * 1. Connexion Microsoft dans une petite fenêtre (OAuth 2.0 avec PKCE, sans bibliothèque).
 *    Microsoft renvoie la fenêtre sur public/oauth-retour.html, qui transmet la réponse à
 *    l'onglet du site (BroadcastChannel : la page de connexion de Microsoft coupe le lien
 *    habituel entre les deux fenêtres).
 * 2. Le sélecteur de OneDrive s'affiche par-dessus la page (cadre intégré).
 * 3. Les vidéos choisies sont téléchargées par le navigateur, depuis un lien temporaire
 *    fourni par Microsoft.
 *
 * Autorisation demandée : lecture seule (OneDrive.ReadOnly). Le jeton reste en mémoire dans
 * l'onglet (une heure au plus), il n'est enregistré nulle part.
 */
import { getUiLanguage, t } from "../../i18n";
import { VIDEO_EXTENSIONS } from "../video-files";
import { CLOUD_ENV } from "./config";
import { cloudFetch, CloudError, downloadFile, httpError, type CloudItem } from "./download";

const SERVICE = "OneDrive";
const AUTHORITY = "https://login.microsoftonline.com/consumers/oauth2/v2.0";
const SCOPE = "OneDrive.ReadOnly";
const PICKER_URL = "https://onedrive.live.com/picker/_layouts/15/FilePicker.aspx";

/** Page de retour après la connexion (à déclarer telle quelle chez Microsoft). */
export const OAUTH_RETURN_PATH = "/oauth-retour.html";
/** Canal entre la page de retour et l'onglet du site (même nom dans public/oauth-retour.html). */
export const OAUTH_CHANNEL = "clips-studio-oauth";

// ---------- PKCE (fonctions pures, testées) ----------

export function base64url(bytes: Uint8Array): string {
  let s = "";
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

export function randomToken(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Empreinte SHA-256 du code secret, envoyée à Microsoft avant la connexion. */
export async function pkceChallenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

// ---------- Connexion ----------

let cached: { token: string; expires: number } | null = null;

const aborted = () => new DOMException("Annulé", "AbortError");

/** Attend la réponse de Microsoft, transmise par public/oauth-retour.html. */
function waitForReturn(state: string, signal: AbortSignal): Promise<URLSearchParams> {
  return new Promise((resolve, reject) => {
    const channel = typeof BroadcastChannel !== "undefined" ? new BroadcastChannel(OAUTH_CHANNEL) : null;
    const finish = (params: URLSearchParams | null, error?: unknown) => {
      clearTimeout(timer);
      channel?.close();
      window.removeEventListener("message", onWindow);
      signal.removeEventListener("abort", onAbort);
      if (params) resolve(params);
      else reject(error);
    };
    const onData = (data: unknown) => {
      const msg = data as { source?: unknown; hash?: unknown; search?: unknown } | null;
      if (msg?.source !== OAUTH_CHANNEL) return;
      const raw = typeof msg.hash === "string" && msg.hash.length > 1 ? msg.hash : String(msg.search ?? "");
      const params = new URLSearchParams(raw.replace(/^[#?]/, ""));
      if (params.get("state") === state) finish(params);
    };
    const onWindow = (e: MessageEvent) => e.origin === window.location.origin && onData(e.data);
    const onAbort = () => finish(null, aborted());
    // On ne peut pas savoir si la fenêtre a été fermée (Microsoft coupe le lien) : délai maximal.
    const timer = setTimeout(() => finish(null, new CloudError(t.cloud.signInFailed(SERVICE))), 15 * 60_000);
    channel?.addEventListener("message", (e) => onData(e.data));
    window.addEventListener("message", onWindow);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

/** Connexion dans la fenêtre `popup` (déjà ouverte) ; null si l'utilisateur refuse. */
async function signIn(popup: Window, signal: AbortSignal): Promise<string | null> {
  const verifier = randomToken(32);
  const state = randomToken(16);
  const redirectUri = window.location.origin + OAUTH_RETURN_PATH;
  const query = new URLSearchParams({
    client_id: CLOUD_ENV.microsoftClientId,
    response_type: "code",
    response_mode: "fragment",
    redirect_uri: redirectUri,
    scope: SCOPE,
    state,
    code_challenge: await pkceChallenge(verifier),
    code_challenge_method: "S256",
  });
  const waiting = waitForReturn(state, signal);
  popup.location.href = `${AUTHORITY}/authorize?${query}`;

  let params: URLSearchParams;
  try {
    params = await waiting;
  } catch (e) {
    try {
      popup.close();
    } catch {
      /* fenêtre déjà détachée */
    }
    throw e;
  }
  const error = params.get("error");
  const code = params.get("code");
  if (error === "access_denied") return null;
  if (error || !code) {
    console.error("Connexion Microsoft refusée", error, params.get("error_description"));
    throw new CloudError(t.cloud.signInFailed(SERVICE));
  }

  const res = await cloudFetch(`${AUTHORITY}/token`, {
    method: "POST",
    body: new URLSearchParams({
      client_id: CLOUD_ENV.microsoftClientId,
      grant_type: "authorization_code",
      code,
      redirect_uri: redirectUri,
      code_verifier: verifier,
      scope: SCOPE,
    }),
    signal,
  });
  const json = (await res.json().catch(() => ({}))) as { access_token?: string; expires_in?: number; error_description?: string };
  if (!res.ok || !json.access_token) {
    console.error("Jeton Microsoft refusé", res.status, json.error_description);
    throw new CloudError(t.cloud.signInFailed(SERVICE));
  }
  cached = { token: json.access_token, expires: Date.now() + (Number(json.expires_in) || 3600) * 1000 };
  return json.access_token;
}

// ---------- Sélecteur (cadre intégré à la page) ----------

interface PickedItem {
  id: string;
  name?: string;
  size?: number;
  parentReference?: { driveId?: string };
  "@sharePoint.endpoint"?: string;
}

interface PickerCommand {
  command?: string;
  items?: PickedItem[];
}

const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" aria-hidden="true" class="h-5 w-5"><path d="M6 6l12 12M18 6L6 18"/></svg>';

function showPicker(token: string, signal: AbortSignal): Promise<PickedItem[] | null> {
  return new Promise((resolve) => {
    const channelId = randomToken(12);
    const frameName = `onedrive-picker-${channelId}`;
    const label = t.cloud.pickerTitle(SERVICE);
    const previousFocus = document.activeElement as HTMLElement | null;

    const overlay = document.createElement("div");
    overlay.className = "fixed inset-0 z-[60] grid place-items-center bg-black/60 p-3 backdrop-blur-[2px] animate-fade-in sm:p-6";
    const panel = document.createElement("div");
    panel.setAttribute("role", "dialog");
    panel.setAttribute("aria-modal", "true");
    panel.setAttribute("aria-label", label);
    panel.className =
      "flex h-full max-h-[760px] w-full max-w-[1100px] flex-col overflow-hidden rounded-2xl border border-line bg-surface text-fg shadow-[var(--shadow-pop)] animate-pop-in";
    const bar = document.createElement("div");
    bar.className = "flex items-center justify-between gap-3 border-b border-line py-2 pl-4 pr-2";
    const title = document.createElement("p");
    title.className = "text-sm font-semibold";
    title.textContent = label;
    const closeButton = document.createElement("button");
    closeButton.type = "button";
    closeButton.setAttribute("aria-label", t.common.close);
    closeButton.title = t.common.close;
    closeButton.className =
      "grid h-9 w-9 place-items-center rounded-lg text-muted transition-colors hover:bg-raised hover:text-fg";
    closeButton.innerHTML = CLOSE_ICON;
    const iframe = document.createElement("iframe");
    iframe.name = frameName;
    iframe.title = label;
    iframe.className = "min-h-0 w-full flex-1 border-0 bg-white";
    bar.append(title, closeButton);
    panel.append(bar, iframe);
    overlay.append(panel);
    document.body.append(overlay);

    let port: MessagePort | null = null;
    let done = false;
    const finish = (items: PickedItem[] | null) => {
      if (done) return;
      done = true;
      window.removeEventListener("message", onWindow);
      document.removeEventListener("keydown", onKey, true);
      signal.removeEventListener("abort", onAbort);
      port?.close();
      overlay.remove();
      previousFocus?.focus?.({ preventScroll: true });
      resolve(items);
    };
    const onAbort = () => finish(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        finish(null);
      }
    };

    const reply = (id: unknown, data: Record<string, unknown>) => port?.postMessage({ type: "result", id, data });
    const onPort = (e: MessageEvent) => {
      const msg = e.data as { type?: string; id?: unknown; data?: PickerCommand } | null;
      if (msg?.type !== "command") return;
      port?.postMessage({ type: "acknowledge", id: msg.id });
      switch (msg.data?.command) {
        case "authenticate":
          reply(msg.id, { result: "token", token });
          break;
        case "pick":
          reply(msg.id, { result: "success" });
          finish(msg.data.items ?? []);
          break;
        case "close":
          finish(null);
          break;
        default:
          reply(msg.id, { result: "error", error: { code: "unsupportedCommand", message: msg.data?.command } });
      }
    };
    const onWindow = (e: MessageEvent) => {
      if (e.source !== iframe.contentWindow) return;
      const msg = e.data as { type?: string; channelId?: string } | null;
      if (msg?.type !== "initialize" || msg.channelId !== channelId || !e.ports[0]) return;
      port = e.ports[0];
      port.addEventListener("message", onPort);
      port.start();
      port.postMessage({ type: "activate" });
    };

    window.addEventListener("message", onWindow);
    document.addEventListener("keydown", onKey, true);
    signal.addEventListener("abort", onAbort, { once: true });
    closeButton.addEventListener("click", () => finish(null));
    iframe.addEventListener("load", () => iframe.focus(), { once: true });

    // Le sélecteur s'ouvre par un envoi de formulaire (méthode imposée par Microsoft).
    const options = {
      sdk: "8.0",
      entry: { oneDrive: { files: {} } },
      authentication: {},
      messaging: { origin: window.location.origin, channelId },
      selection: { mode: "multiple" },
      typesAndSources: {
        mode: "files",
        filters: VIDEO_EXTENSIONS.map((ext) => `.${ext}`),
        pivots: { oneDrive: true, recent: true },
      },
    };
    const form = document.createElement("form");
    form.method = "POST";
    form.target = frameName;
    form.action = `${PICKER_URL}?${new URLSearchParams({
      filePicker: JSON.stringify(options),
      locale: getUiLanguage() === "fr" ? "fr-fr" : "en-us",
    })}`;
    const input = document.createElement("input");
    input.type = "hidden";
    input.name = "access_token";
    input.value = token;
    form.append(input);
    document.body.append(form);
    form.submit();
    form.remove();
  });
}

// ---------- Téléchargement ----------

interface DriveItem {
  name?: string;
  size?: number;
  lastModifiedDateTime?: string;
  file?: { mimeType?: string };
  "@content.downloadUrl"?: string;
  "@microsoft.graph.downloadUrl"?: string;
}

function toCloudItem(item: PickedItem, token: string): CloudItem {
  return {
    name: item.name,
    size: item.size,
    download: async (signal, onProgress) => {
      const endpoint = item["@sharePoint.endpoint"];
      const driveId = item.parentReference?.driveId;
      if (!endpoint || !driveId) throw new CloudError(t.cloud.notFound);
      const infoUrl = `${endpoint}/drives/${encodeURIComponent(driveId)}/items/${encodeURIComponent(item.id)}`;
      const auth = { Authorization: `Bearer ${token}` };
      const res = await cloudFetch(infoUrl, { headers: auth, signal });
      if (!res.ok) throw httpError(res.status);
      const info = (await res.json()) as DriveItem;
      // Lien temporaire déjà autorisé : pas besoin d'envoyer le jeton (ni de détour par une redirection).
      const direct = info["@content.downloadUrl"] ?? info["@microsoft.graph.downloadUrl"];
      const name = info.name ?? item.name ?? `onedrive-${item.id}.mp4`;
      return downloadFile(direct ?? `${infoUrl}/content`, {
        name,
        type: info.file?.mimeType ?? "",
        size: info.size ?? item.size,
        lastModified: Date.parse(info.lastModifiedDateTime ?? "") || 0,
        headers: direct ? undefined : auth,
        signal,
        onProgress,
      });
    },
  };
}

/**
 * Ouvre OneDrive ; null si l'utilisateur renonce.
 * À appeler directement dans le clic (avant toute attente) : la fenêtre de connexion doit
 * s'ouvrir tout de suite, sinon le navigateur la bloque.
 */
export async function pickFromOneDrive(signal: AbortSignal, onSignIn?: () => void): Promise<CloudItem[] | null> {
  let token = cached && cached.expires > Date.now() + 5 * 60_000 ? cached.token : null;
  if (!token) {
    const left = Math.max(0, window.screenX + (window.outerWidth - 500) / 2);
    const top = Math.max(0, window.screenY + (window.outerHeight - 640) / 2);
    const popup = window.open("about:blank", "clips-onedrive-login", `popup,width=500,height=640,left=${left},top=${top}`);
    if (!popup) throw new CloudError(t.cloud.popupBlocked);
    onSignIn?.();
    token = await signIn(popup, signal);
    if (!token) return null;
  }
  if (signal.aborted) throw aborted();
  const items = await showPicker(token, signal);
  if (!items?.length) return null;
  const pickedToken = token;
  return items.map((item) => toCloudItem(item, pickedToken));
}
