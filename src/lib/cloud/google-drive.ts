/**
 * Import depuis Google Drive : sélecteur officiel de Google (Google Picker).
 *
 * 1. Google demande à l'utilisateur l'accès aux SEULS fichiers qu'il va choisir (autorisation
 *    « drive.file » : l'application ne voit rien d'autre de son Drive).
 * 2. Le sélecteur de Google s'ouvre sur ses vidéos.
 * 3. Les vidéos choisies sont téléchargées par le navigateur (API Google Drive).
 *
 * L'accès donné par Google (jeton) reste en mémoire dans l'onglet, une heure au plus ;
 * il n'est enregistré nulle part.
 */
import { getUiLanguage, t } from "../../i18n";
import { CLOUD_ENV } from "./config";
import { CloudError, downloadFile, loadScript, untilAborted, type CloudItem } from "./download";

const SERVICE = "Google Drive";
const SCOPE = "https://www.googleapis.com/auth/drive.file";

// ---------- Types minimaux des bibliothèques de Google ----------

interface TokenResponse {
  access_token?: string;
  expires_in?: number | string;
  error?: string;
}
interface TokenClient {
  requestAccessToken(options?: { prompt?: string }): void;
}
interface PickerDoc {
  id: string;
  name?: string;
  mimeType?: string;
  sizeBytes?: number | string;
  lastEditedUtc?: number;
}
interface PickerData {
  action: string;
  docs?: PickerDoc[];
}
interface PickerBuilder {
  addView(view: unknown): PickerBuilder;
  enableFeature(feature: string): PickerBuilder;
  setOAuthToken(token: string): PickerBuilder;
  setDeveloperKey(key: string): PickerBuilder;
  setAppId(id: string): PickerBuilder;
  setLocale(locale: string): PickerBuilder;
  setOrigin(origin: string): PickerBuilder;
  setTitle(title: string): PickerBuilder;
  setCallback(callback: (data: PickerData) => void): PickerBuilder;
  build(): { setVisible(visible: boolean): void; dispose(): void };
}
interface GooglePicker {
  Action: { PICKED: string; CANCEL: string };
  ViewId: { DOCS_VIDEOS: string };
  Feature: { MULTISELECT_ENABLED: string };
  DocsView: new (viewId?: string) => { setIncludeFolders(include: boolean): unknown };
  PickerBuilder: new () => PickerBuilder;
}
interface GoogleWindow {
  gapi?: { load(name: string, options: { callback: () => void; onerror: () => void }): void };
  google?: {
    accounts?: {
      oauth2: {
        initTokenClient(config: {
          client_id: string;
          scope: string;
          include_granted_scopes?: boolean;
          callback: (response: TokenResponse) => void;
          error_callback?: (error: { type?: string }) => void;
        }): TokenClient;
      };
    };
    picker?: GooglePicker;
  };
}

const win = () => window as unknown as GoogleWindow;

// ---------- Chargement ----------

let pickerReady: Promise<void> | null = null;

function loadGoogle(): Promise<void> {
  pickerReady ??= Promise.all([
    loadScript("https://accounts.google.com/gsi/client", SERVICE),
    loadScript("https://apis.google.com/js/api.js", SERVICE).then(
      () =>
        new Promise<void>((resolve, reject) =>
          win().gapi!.load("picker", { callback: resolve, onerror: () => reject(new CloudError(t.cloud.scriptFailed(SERVICE))) }),
        ),
    ),
  ]).then(
    () => undefined,
    (e) => {
      pickerReady = null; // nouvel essai au prochain clic
      throw e;
    },
  );
  return pickerReady;
}

// ---------- Autorisation ----------

let cached: { token: string; expires: number } | null = null;

/** Jeton d'accès (fenêtre de Google si besoin) ; null si l'utilisateur renonce. */
function getToken(): Promise<string | null> {
  if (cached && cached.expires > Date.now() + 5 * 60_000) return Promise.resolve(cached.token);
  return new Promise((resolve, reject) => {
    const client = win().google!.accounts!.oauth2.initTokenClient({
      client_id: CLOUD_ENV.googleClientId,
      scope: SCOPE,
      // Sinon Google rajoute les autorisations déjà données à ce client (ex. YouTube),
      // et refuse le mélange : « scopes that cannot be requested together ».
      include_granted_scopes: false,
      callback: (r) => {
        if (!r.access_token) {
          // Refus de l'utilisateur : simple annulation. Autre erreur : on l'explique.
          if (r.error && r.error !== "access_denied") reject(new CloudError(t.cloud.signInFailed(SERVICE)));
          else resolve(null);
          return;
        }
        cached = { token: r.access_token, expires: Date.now() + (Number(r.expires_in) || 3600) * 1000 };
        resolve(r.access_token);
      },
      error_callback: (e) => {
        if (e.type === "popup_failed_to_open") reject(new CloudError(t.cloud.popupBlocked));
        else if (e.type === "popup_closed") resolve(null);
        else reject(new CloudError(t.cloud.signInFailed(SERVICE)));
      },
    });
    client.requestAccessToken({ prompt: "" });
  });
}

// ---------- Sélection ----------

function showPicker(token: string, signal: AbortSignal): Promise<PickerDoc[] | null> {
  const picker = win().google!.picker!;
  return new Promise((resolve) => {
    const view = new picker.DocsView(picker.ViewId.DOCS_VIDEOS);
    view.setIncludeFolders(true);
    const dialog = new picker.PickerBuilder()
      .addView(view)
      .enableFeature(picker.Feature.MULTISELECT_ENABLED)
      .setOAuthToken(token)
      .setDeveloperKey(CLOUD_ENV.googleApiKey)
      // Indispensable : c'est ce qui donne à l'application l'accès aux fichiers choisis.
      .setAppId(CLOUD_ENV.googleAppId)
      .setLocale(getUiLanguage())
      .setOrigin(window.location.origin)
      .setTitle(t.cloud.pickerTitle(SERVICE))
      .setCallback((data) => {
        if (data.action === picker.Action.PICKED) finish(data.docs ?? []);
        else if (data.action === picker.Action.CANCEL) finish(null);
      })
      .build();
    const finish = (docs: PickerDoc[] | null) => {
      signal.removeEventListener("abort", onAbort);
      dialog.dispose();
      resolve(docs);
    };
    const onAbort = () => finish(null);
    signal.addEventListener("abort", onAbort, { once: true });
    dialog.setVisible(true);
  });
}

/** Ouvre le sélecteur de Google Drive ; null si l'utilisateur renonce. */
export async function pickFromGoogleDrive(signal: AbortSignal): Promise<CloudItem[] | null> {
  await untilAborted(loadGoogle(), signal);
  const token = await untilAborted(getToken(), signal);
  if (!token) return null;
  const docs = await showPicker(token, signal);
  if (!docs?.length) return null;

  return docs.map((doc) => {
    const name = doc.name || `${doc.id}.mp4`;
    const size = doc.sizeBytes !== undefined ? Number(doc.sizeBytes) || undefined : undefined;
    return {
      name,
      size,
      download: (signal, onProgress) =>
        downloadFile(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(doc.id)}?alt=media&supportsAllDrives=true`,
          {
            name,
            type: doc.mimeType ?? "",
            size,
            lastModified: doc.lastEditedUtc,
            headers: { Authorization: `Bearer ${token}` },
            signal,
            onProgress,
          },
        ),
    };
  });
}
