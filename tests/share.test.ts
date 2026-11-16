import assert from "node:assert/strict";
import { test } from "node:test";
import {
  CLIP_MIME,
  clipFile,
  deviceOf,
  isInAppBrowser,
  shareClip,
  shareOutcome,
  shareSupport,
  type ShareNavigator,
} from "../src/lib/share";

/** DOMException comme celles des navigateurs (nom seul compte). */
const domError = (name: string) => Object.assign(new Error(name), { name });

/**
 * Faux navigateur. `gesture` imite l'activation par l'utilisateur de Safari : vraie seulement
 * pendant le clic (synchrone) ; tout appel à `share` après une attente est refusé.
 */
function fakeBrowser(opts: {
  canShareFiles?: boolean | "missing";
  share?: "missing" | "resolve" | "abort" | "busy" | "type";
  acceptedTypes?: string[];
}) {
  let gesture = false;
  const calls: ShareData[] = [];
  const nav: ShareNavigator = {};
  if (opts.share !== "missing") {
    nav.share = (data?: ShareData) => {
      if (!gesture) return Promise.reject(domError("NotAllowedError"));
      calls.push(data!);
      if (opts.share === "abort") return Promise.reject(domError("AbortError"));
      if (opts.share === "busy") return Promise.reject(domError("InvalidStateError"));
      if (opts.share === "type") return Promise.reject(new TypeError("unsupported"));
      return Promise.resolve();
    };
  }
  if (opts.canShareFiles !== "missing") {
    nav.canShare = (data?: ShareData) => {
      const files = data?.files ?? [];
      if (!files.length) return true;
      if (!opts.canShareFiles) return false;
      const types = opts.acceptedTypes ?? [CLIP_MIME];
      return files.every((f) => types.includes(f.type));
    };
  }
  /** Simule un clic : `fn` s'exécute pendant le geste, qui se termine juste après. */
  const click = <T>(fn: () => T): T => {
    gesture = true;
    try {
      return fn();
    } finally {
      gesture = false;
    }
  };
  return { nav, calls, click };
}

const blob = new Blob([new Uint8Array(1024)], { type: "" });

test("fichier partagé : nom de l'export, type vidéo explicite même si le blob n'en a pas", () => {
  const f = clipFile(blob, "ma-video_clip-1_9x16_1080p.mp4");
  assert.equal(f.name, "ma-video_clip-1_9x16_1080p.mp4");
  assert.equal(f.type, "video/mp4");
  assert.equal(f.size, 1024);
});

test("iPhone (Safari 15+) et Android (Chrome, Samsung Internet) : partage de la vidéo possible", () => {
  const { nav } = fakeBrowser({ canShareFiles: true, share: "resolve" });
  assert.deepEqual(shareSupport({ nav, secure: true }), { ok: true });
  assert.deepEqual(shareSupport({ nav, secure: true }, clipFile(blob, "a.mp4")), { ok: true });
});

test("page en http (téléphone sur l'adresse locale du PC) : refusé avant tout, raison claire", () => {
  const { nav } = fakeBrowser({ canShareFiles: true, share: "resolve" });
  assert.deepEqual(shareSupport({ nav, secure: false }), { ok: false, reason: "insecure" });
});

test("sans API (Firefox ordinateur, navigateur intégré à une application)", () => {
  const { nav } = fakeBrowser({ canShareFiles: "missing", share: "missing" });
  assert.deepEqual(shareSupport({ nav, secure: true }), { ok: false, reason: "no-api" });
  assert.deepEqual(shareSupport({ nav: null, secure: true }), { ok: false, reason: "no-api" });
});

test("partage de liens seulement (Firefox Android : pas de canShare ; iOS 14 : canShare refuse les fichiers)", () => {
  const firefox = fakeBrowser({ canShareFiles: "missing", share: "resolve" });
  assert.deepEqual(shareSupport({ nav: firefox.nav, secure: true }), { ok: false, reason: "no-files" });
  const ios14 = fakeBrowser({ canShareFiles: false, share: "resolve" });
  assert.deepEqual(shareSupport({ nav: ios14.nav, secure: true }), { ok: false, reason: "no-files" });
});

test("canShare qui lève une erreur : traité comme « pas de fichiers »", () => {
  const nav: ShareNavigator = {
    share: () => Promise.resolve(),
    canShare: () => {
      throw new TypeError("boom");
    },
  };
  assert.deepEqual(shareSupport({ nav, secure: true }), { ok: false, reason: "no-files" });
});

test("partage : la vidéo seule est transmise (aucun texte joint), dans le geste", async () => {
  const b = fakeBrowser({ canShareFiles: true, share: "resolve" });
  const file = clipFile(blob, "clip.mp4");
  const outcome = await b.click(() => shareClip(b.nav, file));
  assert.equal(outcome, "shared");
  assert.equal(b.calls.length, 1);
  assert.deepEqual(Object.keys(b.calls[0]), ["files"]);
  assert.equal(b.calls[0].files![0], file);
});

test("Safari strict : un partage lancé après une attente est refusé (d'où l'appel immédiat)", async () => {
  const b = fakeBrowser({ canShareFiles: true, share: "resolve" });
  const file = clipFile(blob, "clip.mp4");
  // Mauvaise façon : attendre quelque chose avant d'appeler share.
  const late = await b.click(async () => {
    await Promise.resolve();
    return shareClip(b.nav, file);
  });
  assert.equal(late, "refused");
  // Bonne façon : shareClip appelle share tout de suite.
  assert.equal(await b.click(() => shareClip(b.nav, file)), "shared");
});

test("issues : annulé, déjà ouvert, fichier refusé — jamais « publié »", async () => {
  const file = clipFile(blob, "clip.mp4");
  const abort = fakeBrowser({ canShareFiles: true, share: "abort" });
  assert.equal(await abort.click(() => shareClip(abort.nav, file)), "cancelled");
  const busy = fakeBrowser({ canShareFiles: true, share: "busy" });
  assert.equal(await busy.click(() => shareClip(busy.nav, file)), "busy");
  const type = fakeBrowser({ canShareFiles: true, share: "type" });
  assert.equal(await type.click(() => shareClip(type.nav, file)), "unsupported");
  const none = fakeBrowser({ share: "missing", canShareFiles: "missing" });
  assert.equal(await shareClip(none.nav, file), "unsupported");
});

test("share qui lève une erreur au lieu de rejeter : issue renvoyée, pas d'exception", async () => {
  const nav: ShareNavigator = {
    share: () => {
      throw domError("NotAllowedError");
    },
  };
  assert.equal(await shareClip(nav, clipFile(blob, "clip.mp4")), "refused");
});

test("traduction des erreurs du navigateur", () => {
  assert.equal(shareOutcome(domError("AbortError")), "cancelled");
  assert.equal(shareOutcome(domError("NotAllowedError")), "refused");
  assert.equal(shareOutcome(domError("SecurityError")), "refused");
  assert.equal(shareOutcome(domError("InvalidStateError")), "busy");
  assert.equal(shareOutcome(domError("DataError")), "unsupported");
  assert.equal(shareOutcome(new TypeError("x")), "unsupported");
  assert.equal(shareOutcome(domError("OperationError")), "failed");
  assert.equal(shareOutcome(null), "failed");
});

const UA = {
  iphone:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Mobile/15E148 Safari/604.1",
  chromeIos:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/131.0.6778.73 Mobile/15E148 Safari/604.1",
  ipad: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.1 Safari/605.1.15",
  android:
    "Mozilla/5.0 (Linux; Android 15; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36",
  samsung:
    "Mozilla/5.0 (Linux; Android 14; SM-S921B) AppleWebKit/537.36 (KHTML, like Gecko) SamsungBrowser/27.0 Chrome/125.0.0.0 Mobile Safari/537.36",
  windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36 Edg/131.0.0.0",
  instagram:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 18_1 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 Instagram 357.0.0.25.101 (iPhone15,3; iOS 18_1; fr_FR; fr)",
  tiktok:
    "Mozilla/5.0 (Linux; Android 14; SM-A546B Build/UP1A; wv) AppleWebKit/537.36 (KHTML, like Gecko) Version/4.0 Chrome/125.0.0.0 Mobile Safari/537.36 trill_350003 BytedanceWebview/d8a21c6",
  facebook:
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148 [FBAN/FBIOS;FBAV/470.0.0.40.108;FBBV/123]",
};

test("appareil : iPhone (Safari et Chrome iOS), iPad (se dit Mac, mais tactile), Android", () => {
  assert.equal(deviceOf(UA.iphone), "ios");
  assert.equal(deviceOf(UA.chromeIos), "ios");
  assert.equal(deviceOf(UA.ipad, 5), "ios");
  assert.equal(deviceOf(UA.ipad, 0), "other"); // vrai Mac
  assert.equal(deviceOf(UA.android), "android");
  assert.equal(deviceOf(UA.samsung), "android");
  assert.equal(deviceOf(UA.windows), "other");
});

test("navigateurs intégrés aux applications repérés, navigateurs normaux non", () => {
  assert.ok(isInAppBrowser(UA.instagram));
  assert.ok(isInAppBrowser(UA.tiktok));
  assert.ok(isInAppBrowser(UA.facebook));
  for (const ua of [UA.iphone, UA.chromeIos, UA.android, UA.samsung, UA.windows]) assert.ok(!isInAppBrowser(ua), ua);
});
