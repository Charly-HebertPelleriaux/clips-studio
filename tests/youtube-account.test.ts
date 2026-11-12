/**
 * Chaîne YouTube connectée (étape 6.2) : lecture des réponses de l'API YouTube et des erreurs
 * de Google. Les appels réseau eux-mêmes se testent dans Chrome (fenêtre de Google).
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { setUiLanguage } from "../src/i18n";
import { authErrorKind, expiryFrom, GoogleAuthError } from "../src/lib/google-identity";
import {
  apiErrorKind,
  parseChannel,
  parseIsoDuration,
  parseOwnership,
  parsePlaylistPage,
  parseVideos,
  YouTubeApiError,
} from "../src/lib/youtube-account";
import { youtubeErrorMessage } from "../src/lib/youtube-errors";

test("durées ISO 8601 de YouTube", () => {
  assert.equal(parseIsoDuration("PT45S"), 45);
  assert.equal(parseIsoDuration("PT3M2S"), 182);
  assert.equal(parseIsoDuration("PT1H"), 3600);
  assert.equal(parseIsoDuration("PT1H2M3S"), 3723);
  assert.equal(parseIsoDuration("P1DT2H"), 93600);
  assert.equal(parseIsoDuration("P0D"), 0); // direct en cours
  assert.equal(parseIsoDuration("bonjour"), 0);
  assert.equal(parseIsoDuration(undefined), 0);
});

test("chaîne du compte : nom, image et liste « Mises en ligne »", () => {
  const data = {
    items: [
      {
        id: "UC123",
        snippet: {
          title: "Ma chaîne",
          thumbnails: { default: { url: "https://yt3.ggpht.com/a=s88" }, medium: { url: "https://yt3.ggpht.com/a=s240" } },
        },
        contentDetails: { relatedPlaylists: { uploads: "UU123", likes: "" } },
      },
    ],
  };
  assert.deepEqual(parseChannel(data), {
    id: "UC123",
    title: "Ma chaîne",
    thumbnail: "https://yt3.ggpht.com/a=s88",
    uploadsPlaylistId: "UU123",
  });
  // Compte Google sans chaîne : YouTube renvoie une liste vide (ou pas de liste du tout).
  assert.equal(parseChannel({ items: [] }), null);
  assert.equal(parseChannel({ pageInfo: { totalResults: 0 } }), null);
  assert.equal(parseChannel(null), null);
});

test("page de la liste « Mises en ligne » : identifiants valides et page suivante", () => {
  const page = parsePlaylistPage({
    nextPageToken: "CDIQAA",
    items: [
      { contentDetails: { videoId: "aaaaaaaaaaa" } },
      { contentDetails: { videoId: "court" } },
      { contentDetails: {} },
      { contentDetails: { videoId: "bbbbbbbbbbb" } },
    ],
  });
  assert.deepEqual(page, { ids: ["aaaaaaaaaaa", "bbbbbbbbbbb"], nextPageToken: "CDIQAA" });
  assert.deepEqual(parsePlaylistPage({ items: [] }), { ids: [], nextPageToken: null });
});

test("vidéos : ordre de la liste, durée, statut ; vidéos supprimées écartées", () => {
  const videos = parseVideos(
    {
      items: [
        {
          id: "bbbbbbbbbbb",
          snippet: { title: "Deuxième", publishedAt: "2026-11-01T10:00:00Z", thumbnails: { medium: { url: "https://i.ytimg.com/vi/b/mq.jpg" } } },
          contentDetails: { duration: "PT12M" },
          status: { privacyStatus: "unlisted" },
        },
        {
          id: "aaaaaaaaaaa",
          snippet: { title: "Première", publishedAt: "2026-11-02T10:00:00Z", thumbnails: {} },
          contentDetails: { duration: "PT1H0M5S" },
          status: { privacyStatus: "public" },
        },
      ],
    },
    ["aaaaaaaaaaa", "ccccccccccc", "bbbbbbbbbbb"],
  );
  assert.deepEqual(
    videos.map((v) => [v.id, v.title, v.duration, v.privacy, v.thumbnail]),
    [
      ["aaaaaaaaaaa", "Première", 3605, "public", ""],
      ["bbbbbbbbbbb", "Deuxième", 720, "unlisted", "https://i.ytimg.com/vi/b/mq.jpg"],
    ],
  );
  // Statut inconnu : traité comme privé (prudence).
  assert.equal(parseVideos({ items: [{ id: "x", status: {} }] }, ["x"])[0].privacy, "private");
});

test("erreurs de l'API YouTube", () => {
  const body = (reason: string) => ({ error: { code: 403, errors: [{ reason }] } });
  assert.equal(apiErrorKind(401, {}), "unauthorized");
  assert.equal(apiErrorKind(403, body("quotaExceeded")), "quota");
  assert.equal(apiErrorKind(403, body("insufficientPermissions")), "scope");
  assert.equal(apiErrorKind(403, { error: { details: [{ reason: "ACCESS_TOKEN_SCOPE_INSUFFICIENT" }] } }), "scope");
  assert.equal(apiErrorKind(403, body("accessNotConfigured")), "forbidden");
  assert.equal(apiErrorKind(429, null), "quota");
  assert.equal(apiErrorKind(503, null), "network");
});

test("erreurs de la fenêtre de Google et durée de l'accès", () => {
  assert.equal(authErrorKind("access_denied"), "denied");
  assert.equal(authErrorKind("popup_closed"), "closed");
  assert.equal(authErrorKind("popup_failed_to_open"), "popup-blocked");
  assert.equal(authErrorKind("invalid_request"), "unknown");
  // Une minute de marge ; 1 h par défaut si Google ne précise pas.
  assert.equal(expiryFrom(3599, 1000), 1000 + 3539 * 1000);
  assert.equal(expiryFrom("3600", 0), 3540 * 1000);
  assert.equal(expiryFrom(undefined, 0), 3540 * 1000);
});

test("messages affichés, en français et en anglais", () => {
  assert.match(youtubeErrorMessage(new YouTubeApiError("quota")), /Limite quotidienne/);
  assert.match(youtubeErrorMessage(new YouTubeApiError("no-channel")), /pas de chaîne/);
  assert.match(youtubeErrorMessage(new GoogleAuthError("closed")), /utilisateurs de test/);
  assert.match(youtubeErrorMessage(new Error("?")), /Réessayez/);
  setUiLanguage("en");
  try {
    assert.match(youtubeErrorMessage(new GoogleAuthError("popup-blocked")), /blocked the Google window/);
  } finally {
    setUiLanguage("fr");
  }
});

test("lien collé : vidéo de la chaîne connectée ou d'une autre chaîne", () => {
  const item = (channelId: string) => ({
    items: [
      {
        id: "aaaaaaaaaaa",
        snippet: { channelId, title: "Ma vidéo privée", publishedAt: "2026-11-01T10:00:00Z", thumbnails: {} },
        contentDetails: { duration: "PT27M48S" },
        status: { privacyStatus: "private" },
      },
    ],
  });
  const own = parseOwnership(item("UC123"), "UC123", "aaaaaaaaaaa");
  assert.equal(own.kind, "own");
  if (own.kind === "own") {
    assert.equal(own.video.title, "Ma vidéo privée");
    assert.equal(own.video.duration, 1668);
    assert.equal(own.video.privacy, "private");
  }
  assert.deepEqual(parseOwnership(item("UCautre"), "UC123", "aaaaaaaaaaa"), { kind: "other" });
  // Vidéo privée d'une autre chaîne ou supprimée : absente de la réponse.
  assert.deepEqual(parseOwnership({ items: [] }, "UC123", "aaaaaaaaaaa"), { kind: "other" });
  assert.deepEqual(parseOwnership(item("UC123"), "UC123", "bbbbbbbbbbb"), { kind: "other" });
});
