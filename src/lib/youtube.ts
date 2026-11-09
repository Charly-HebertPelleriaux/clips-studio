/**
 * Liens YouTube : reconnaissance dans un texte collé, et vérification de la vidéo.
 *
 * Les fonctions de reconnaissance sont « pures » (testées dans tests/youtube.test.ts).
 * fetchYouTubeInfo interroge le service public oEmbed de YouTube depuis le navigateur :
 * il renvoie le titre et la chaîne d'une vidéo publique, ou une erreur si elle est
 * introuvable ou privée. Il ne donne PAS accès au fichier vidéo lui-même.
 *
 * Pourquoi pas de téléchargement : les règles de YouTube pour les développeurs interdisent de
 * « télécharger, importer, sauvegarder, mettre en cache ou stocker des copies » de ses vidéos
 * sans accord écrit, et aucune interface officielle ne fournit le fichier. Le parcours conforme :
 * le créateur télécharge sa propre vidéo depuis YouTube Studio, puis l'ajoute comme un fichier.
 */

export interface YouTubeLink {
  /** Identifiant de 11 caractères de la vidéo. */
  id: string;
  kind: "video" | "short" | "live";
  /** Adresse normalisée, sans paramètres de suivi. */
  url: string;
}

/** Lien reconnu comme YouTube mais pas comme une vidéo (playlist, chaîne…), ou lien d'un autre site. */
export interface RejectedLink {
  text: string;
  reason: "not-youtube" | "not-a-video";
}

const ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
  "youtu.be",
  "www.youtu.be",
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

function toUrl(raw: string): URL | null {
  const text = raw.trim();
  if (!text) return null;
  try {
    return new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
}

export function isYouTubeHost(raw: string): boolean {
  const url = toUrl(raw);
  return url !== null && YOUTUBE_HOSTS.has(url.hostname.toLowerCase());
}

/** Reconnaît un lien de vidéo YouTube (watch, youtu.be, shorts, live, embed). Sinon null. */
export function parseYouTubeUrl(raw: string): YouTubeLink | null {
  const url = toUrl(raw);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  if (!YOUTUBE_HOSTS.has(host)) return null;

  const parts = url.pathname.split("/").filter(Boolean);
  let id: string | null = null;
  let kind: YouTubeLink["kind"] = "video";

  if (host.endsWith("youtu.be")) {
    id = parts[0] ?? null;
  } else if (parts[0] === "watch") {
    id = url.searchParams.get("v");
  } else if (parts[0] === "shorts" || parts[0] === "live" || parts[0] === "embed" || parts[0] === "v") {
    id = parts[1] ?? null;
    if (parts[0] === "shorts") kind = "short";
    if (parts[0] === "live") kind = "live";
  }

  if (!id || !ID.test(id)) return null;
  const canonical =
    kind === "short" ? `https://www.youtube.com/shorts/${id}` : `https://www.youtube.com/watch?v=${id}`;
  return { id, kind, url: canonical };
}

/**
 * Sépare un texte collé en : liens de vidéos YouTube, liens refusés, et texte restant.
 * Les liens peuvent être séparés par des espaces, des retours à la ligne ou des virgules.
 */
export function extractLinks(text: string): {
  links: YouTubeLink[];
  rejected: RejectedLink[];
  rest: string;
} {
  const links: YouTubeLink[] = [];
  const rejected: RejectedLink[] = [];
  const rest: string[] = [];

  for (const token of text.split(/[\s,;]+/)) {
    const word = token.replace(/^[<("'«]+|[>)"'».]+$/g, "");
    if (!word) continue;
    const looksLikeLink = /^https?:\/\//i.test(word) || /^(www\.|m\.)?[a-z0-9-]+\.[a-z]{2,}(\/|$)/i.test(word);
    if (!looksLikeLink) {
      rest.push(token);
      continue;
    }
    const link = parseYouTubeUrl(word);
    if (link) links.push(link);
    else rejected.push({ text: word, reason: isYouTubeHost(word) ? "not-a-video" : "not-youtube" });
  }
  return { links, rejected, rest: rest.join(" ") };
}

/** Résultat de la vérification d'un lien saisi dans « Importer depuis YouTube ». */
export type YouTubeInputCheck =
  | { ok: true; link: YouTubeLink }
  | { ok: false; reason: "empty" | "not-a-link" | "not-youtube" | "not-a-video" | "incomplete" };

/**
 * Vérifie un lien collé dans le champ « Importer depuis YouTube » et dit précisément ce qui ne va pas :
 * vide, pas un lien, autre site, lien YouTube qui n'est pas une vidéo (chaîne, playlist),
 * ou lien de vidéo incomplet (identifiant tronqué).
 */
export function checkYouTubeInput(raw: string): YouTubeInputCheck {
  const text = raw.trim();
  if (!text) return { ok: false, reason: "empty" };
  const link = parseYouTubeUrl(text);
  if (link) return { ok: true, link };
  const url = toUrl(text);
  if (!url || !/\./.test(url.hostname) || /\s/.test(text)) return { ok: false, reason: "not-a-link" };
  if (!YOUTUBE_HOSTS.has(url.hostname.toLowerCase())) return { ok: false, reason: "not-youtube" };
  const parts = url.pathname.split("/").filter(Boolean);
  const host = url.hostname.toLowerCase();
  const candidate = host.endsWith("youtu.be")
    ? parts[0]
    : parts[0] === "watch"
      ? url.searchParams.get("v")
      : ["shorts", "live", "embed", "v"].includes(parts[0] ?? "")
        ? parts[1]
        : null;
  return { ok: false, reason: candidate !== null && candidate !== undefined ? "incomplete" : "not-a-video" };
}

/** Page de la vidéo dans YouTube Studio : son créateur peut l'y télécharger (menu ⋮ › Télécharger). */
export function youtubeStudioUrl(id: string): string {
  return `https://studio.youtube.com/video/${id}/edit`;
}

/** Miniature publique de la vidéo (servie par YouTube). */
export function youtubeThumbnail(id: string): string {
  return `https://i.ytimg.com/vi/${id}/mqdefault.jpg`;
}

export type YouTubeInfo =
  | { status: "ok"; title: string; author: string }
  /** private : vidéo privée (ou lecture intégrée désactivée) ; not-found : supprimée ou inexistante. */
  | { status: "unavailable"; reason: "private" | "not-found" }
  | { status: "network-error" };

/** Réponse du service oEmbed → disponibilité de la vidéo (logique pure, testée). */
export function infoFromStatus(status: number): YouTubeInfo | null {
  if (status >= 200 && status < 300) return null; // à lire : titre et chaîne
  if (status === 401 || status === 403) return { status: "unavailable", reason: "private" };
  if (status >= 500 || status === 429) return { status: "network-error" };
  return { status: "unavailable", reason: "not-found" };
}

/** Vérifie qu'une vidéo existe et est publique, et récupère son titre (service oEmbed de YouTube). */
export async function fetchYouTubeInfo(link: YouTubeLink, signal?: AbortSignal): Promise<YouTubeInfo> {
  const endpoint = `https://www.youtube.com/oembed?format=json&url=${encodeURIComponent(link.url)}`;
  let res: Response;
  try {
    res = await fetch(endpoint, { signal });
  } catch (e) {
    if (signal?.aborted) throw e;
    return { status: "network-error" };
  }
  const refused = infoFromStatus(res.status);
  if (refused) return refused;
  try {
    const data = (await res.json()) as { title?: unknown; author_name?: unknown };
    return {
      status: "ok",
      title: typeof data.title === "string" ? data.title : "Vidéo YouTube",
      author: typeof data.author_name === "string" ? data.author_name : "",
    };
  } catch {
    return { status: "network-error" };
  }
}
