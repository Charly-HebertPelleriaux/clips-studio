/**
 * Chaîne YouTube connectée : lecture des réponses de l'API officielle « YouTube Data API v3 ».
 *
 * Tout se passe dans le navigateur de l'utilisateur, avec un accès temporaire (1 h) donné par
 * Google (voir lib/google-identity.ts). Rien n'est envoyé à nos serveurs.
 *
 * Les fonctions de lecture (parse…, apiErrorKind…) sont « pures » : testées dans
 * tests/youtube-account.test.ts. Les appels réseau sont en bas du fichier.
 *
 * Quota : 10 000 unités par jour pour TOUT le site (pas par utilisateur).
 * - chaîne (channels.list) : 1 unité ;
 * - 50 vidéos (playlistItems.list + videos.list) : 2 unités ;
 * - lien collé : la vidéo est-elle de la chaîne connectée ? (videos.list) : 1 unité ;
 * - plus tard, sous-titres (captions.list 50 + captions.download 200) : environ 250 unités.
 */

/** Identifiant client Web (PUBLIC, comme la clé Supabase) : .env.local ou Cloudflare Pages. */
export const GOOGLE_CLIENT_ID = (process.env.NEXT_PUBLIC_GOOGLE_CLIENT_ID ?? "").trim();

/** La connexion de chaîne est-elle disponible (identifiant client configuré) ? */
export const youtubeConnectConfigured = /^[0-9]+-[a-z0-9]+\.apps\.googleusercontent\.com$/.test(GOOGLE_CLIENT_ID);

/**
 * Autorisation demandée. « force-ssl » est la seule qui permette aussi de télécharger les
 * sous-titres de ses propres vidéos (étape 6.4) : on la demande une seule fois, dès maintenant.
 */
export const YOUTUBE_SCOPE = "https://www.googleapis.com/auth/youtube.force-ssl";

const API = "https://www.googleapis.com/youtube/v3";

export interface YouTubeChannel {
  id: string;
  title: string;
  /** Image de la chaîne (servie par Google), ou chaîne vide. */
  thumbnail: string;
  /** Liste « Mises en ligne » de la chaîne : contient toutes ses vidéos, même privées. */
  uploadsPlaylistId: string;
}

export type VideoPrivacy = "public" | "unlisted" | "private";

export interface ChannelVideo {
  id: string;
  title: string;
  thumbnail: string;
  /** Durée en secondes (0 si inconnue, par exemple pendant un direct). */
  duration: number;
  privacy: VideoPrivacy;
  publishedAt: string;
}

export type YouTubeApiErrorKind =
  /** Accès expiré ou retiré : il faut se reconnecter. */
  | "unauthorized"
  /** Quota du jour du site épuisé (remis à zéro à 9 h, heure de Paris). */
  | "quota"
  /** Autorisation insuffisante (case décochée dans la fenêtre de Google). */
  | "scope"
  /** API non activée dans Google Cloud, ou appel refusé pour une autre raison. */
  | "forbidden"
  /** Le compte Google n'a pas de chaîne YouTube. */
  | "no-channel"
  | "network";

export class YouTubeApiError extends Error {
  constructor(public kind: YouTubeApiErrorKind) {
    super(`youtube-api:${kind}`);
    this.name = "YouTubeApiError";
  }
}

// ---------- Lecture des réponses (pur) ----------

/** Durée ISO 8601 de YouTube (« PT1H2M3S », « P1DT2H ») → secondes. 0 si illisible. */
export function parseIsoDuration(text: unknown): number {
  if (typeof text !== "string") return 0;
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?)?$/.exec(text);
  if (!m) return 0;
  const [, d, h, min, s] = m;
  return Number(d ?? 0) * 86400 + Number(h ?? 0) * 3600 + Number(min ?? 0) * 60 + Number(s ?? 0);
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown): string => (typeof v === "string" ? v : "");

/** Meilleure miniature disponible, de la plus adaptée à la plus petite. */
function pickThumbnail(thumbnails: unknown, order: string[]): string {
  const all = obj(thumbnails);
  for (const size of order) {
    const url = str(obj(all[size]).url);
    if (url.startsWith("https://")) return url;
  }
  return "";
}

/** Réponse de channels.list?mine=true → la chaîne, ou null si le compte n'en a pas. */
export function parseChannel(data: unknown): YouTubeChannel | null {
  const item = obj((obj(data).items as unknown[] | undefined)?.[0]);
  const id = str(item.id);
  const uploads = str(obj(obj(item.contentDetails).relatedPlaylists).uploads);
  if (!id || !uploads) return null;
  const snippet = obj(item.snippet);
  return {
    id,
    title: str(snippet.title) || id,
    thumbnail: pickThumbnail(snippet.thumbnails, ["default", "medium", "high"]),
    uploadsPlaylistId: uploads,
  };
}

/** Réponse de playlistItems.list → identifiants des vidéos (dans l'ordre) et page suivante. */
export function parsePlaylistPage(data: unknown): { ids: string[]; nextPageToken: string | null } {
  const items = (obj(data).items as unknown[] | undefined) ?? [];
  const ids = items
    .map((it) => str(obj(obj(it).contentDetails).videoId))
    .filter((id) => /^[A-Za-z0-9_-]{11}$/.test(id));
  return { ids, nextPageToken: str(obj(data).nextPageToken) || null };
}

function privacyOf(value: unknown): VideoPrivacy {
  return value === "public" || value === "unlisted" ? value : "private";
}

/**
 * Réponse de videos.list → vidéos, dans l'ordre des identifiants demandés.
 * Les vidéos absentes de la réponse (supprimées entre-temps) sont écartées.
 */
export function parseVideos(data: unknown, order: string[]): ChannelVideo[] {
  const byId = new Map<string, ChannelVideo>();
  for (const raw of (obj(data).items as unknown[] | undefined) ?? []) {
    const it = obj(raw);
    const id = str(it.id);
    if (!id) continue;
    const snippet = obj(it.snippet);
    byId.set(id, {
      id,
      title: str(snippet.title) || id,
      thumbnail: pickThumbnail(snippet.thumbnails, ["medium", "default", "high"]),
      duration: parseIsoDuration(obj(it.contentDetails).duration),
      privacy: privacyOf(obj(it.status).privacyStatus),
      publishedAt: str(snippet.publishedAt),
    });
  }
  return order.map((id) => byId.get(id)).filter((v): v is ChannelVideo => v !== undefined);
}

/** Vidéo d'un lien collé, vue avec l'accès du propriétaire de la chaîne connectée. */
export type OwnershipResult = { kind: "own"; video: ChannelVideo } | { kind: "other" };

/**
 * Réponse de videos.list?id=… → la vidéo est-elle de la chaîne connectée ?
 * Une vidéo privée d'une autre chaîne n'apparaît pas dans la réponse : « other » aussi.
 */
export function parseOwnership(data: unknown, channelId: string, videoId: string): OwnershipResult {
  const item = ((obj(data).items as unknown[] | undefined) ?? []).map(obj).find((it) => str(it.id) === videoId);
  if (!item || str(obj(item.snippet).channelId) !== channelId) return { kind: "other" };
  const [video] = parseVideos({ items: [item] }, [videoId]);
  return video ? { kind: "own", video } : { kind: "other" };
}

/** Réponse d'erreur de l'API (code HTTP + corps JSON) → cas affiché à l'utilisateur. */
export function apiErrorKind(status: number, body: unknown): YouTubeApiErrorKind {
  const error = obj(obj(body).error);
  const reasons = ((error.errors as unknown[] | undefined) ?? []).map((e) => str(obj(e).reason));
  const detailReasons = ((error.details as unknown[] | undefined) ?? []).map((d) => str(obj(d).reason));
  const all = [...reasons, ...detailReasons];
  if (status === 401) return "unauthorized";
  if (all.some((r) => r === "quotaExceeded" || r === "dailyLimitExceeded" || r === "rateLimitExceeded")) return "quota";
  if (all.some((r) => r === "insufficientPermissions" || r === "ACCESS_TOKEN_SCOPE_INSUFFICIENT")) return "scope";
  if (status === 429) return "quota";
  if (status === 403) return "forbidden";
  if (status >= 500) return "network";
  return "forbidden";
}

// ---------- Appels à l'API (navigateur) ----------

async function call(token: string, path: string, params: Record<string, string>, signal?: AbortSignal): Promise<unknown> {
  const url = `${API}/${path}?${new URLSearchParams(params)}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: `Bearer ${token}` }, signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    throw new YouTubeApiError("network");
  }
  let body: unknown = null;
  try {
    body = await res.json();
  } catch {
    /* corps vide ou illisible */
  }
  if (!res.ok) throw new YouTubeApiError(apiErrorKind(res.status, body));
  return body;
}

/** Chaîne du compte Google autorisé (1 unité de quota). */
export async function fetchMyChannel(token: string, signal?: AbortSignal): Promise<YouTubeChannel> {
  const data = await call(token, "channels", { part: "snippet,contentDetails", mine: "true" }, signal);
  const channel = parseChannel(data);
  if (!channel) throw new YouTubeApiError("no-channel");
  return channel;
}

/**
 * Une page de 50 vidéos de la chaîne, les plus récentes d'abord (2 unités de quota).
 * Comprend les vidéos non répertoriées et privées : l'accès est celui du propriétaire.
 */
export async function fetchMyVideos(
  token: string,
  channel: YouTubeChannel,
  pageToken: string | null,
  signal?: AbortSignal,
): Promise<{ videos: ChannelVideo[]; nextPageToken: string | null }> {
  const params: Record<string, string> = {
    part: "contentDetails",
    playlistId: channel.uploadsPlaylistId,
    maxResults: "50",
  };
  if (pageToken) params.pageToken = pageToken;
  const page = parsePlaylistPage(await call(token, "playlistItems", params, signal));
  if (page.ids.length === 0) return { videos: [], nextPageToken: null };
  const data = await call(
    token,
    "videos",
    { part: "snippet,contentDetails,status", id: page.ids.join(","), maxResults: "50" },
    signal,
  );
  return { videos: parseVideos(data, page.ids), nextPageToken: page.nextPageToken };
}

/** La vidéo d'un lien appartient-elle à la chaîne connectée ? (1 unité de quota) */
export async function fetchOwnership(
  token: string,
  channelId: string,
  videoId: string,
  signal?: AbortSignal,
): Promise<OwnershipResult> {
  const data = await call(token, "videos", { part: "snippet,contentDetails,status", id: videoId }, signal);
  return parseOwnership(data, channelId, videoId);
}
