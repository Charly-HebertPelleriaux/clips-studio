/**
 * Import depuis un drive : lecture des liens MEGA, déchiffrement, PKCE (OneDrive),
 * réglages, et téléchargement (serveur simulé : aucun accès réseau pendant les tests).
 */
import assert from "node:assert/strict";
import { createCipheriv, createHash, randomBytes } from "node:crypto";
import { afterEach, test } from "node:test";
import { missingSettings } from "../src/lib/cloud/config";
import { CloudError, downloadFile, MAX_CLOUD_BYTES, videoType } from "../src/lib/cloud/download";
import {
  base64urlDecode,
  ctrCounter,
  decryptAttributes,
  looksLikeMegaLink,
  megaItemFromLink,
  MegaDecryptor,
  parseMegaLink,
  splitFileKey,
} from "../src/lib/cloud/mega";
import { base64url, pkceChallenge, randomToken } from "../src/lib/cloud/onedrive";
import { t } from "../src/i18n";

const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

const b64url = (bytes: Uint8Array) => Buffer.from(bytes).toString("base64url");

/** Réponse dont le corps arrive par morceaux de tailles variées (comme sur le réseau). */
function chunkedResponse(data: Uint8Array, headers: Record<string, string> = {}, cut?: number): Response {
  const end = cut ?? data.length;
  let at = 0;
  const sizes = [1, 15, 17, 4096, 65536, 100_003];
  let i = 0;
  const body = new ReadableStream<Uint8Array>({
    pull(controller) {
      if (at >= end) return controller.close();
      const n = Math.min(sizes[i++ % sizes.length], end - at);
      controller.enqueue(data.slice(at, at + n));
      at += n;
    },
  });
  return new Response(body, { status: 200, headers });
}

// ---------- Liens MEGA ----------

const KEY = new Uint8Array(32).map((_, i) => i * 7 + 3);
const KEY_TEXT = b64url(KEY);

test("liens MEGA : formes acceptées", () => {
  for (const text of [
    `https://mega.nz/file/AbCd12_-#${KEY_TEXT}`,
    `mega.nz/file/AbCd12_-#${KEY_TEXT}`,
    `  https://mega.nz/embed/AbCd12_-#${KEY_TEXT}  `,
    `https://mega.nz/#!AbCd12_-!${KEY_TEXT}`,
    `https://mega.co.nz/#!AbCd12_-!${KEY_TEXT}`,
  ]) {
    const link = parseMegaLink(text);
    if ("error" in link) assert.fail(`${text} : ${link.error}`);
    assert.equal(link.handle, "AbCd12_-");
    assert.deepEqual([...link.key], [...KEY]);
  }
});

test("liens MEGA : dossiers, autres sites et clés incomplètes refusés", () => {
  assert.deepEqual(parseMegaLink(`https://mega.nz/folder/AbCd12_-#${KEY_TEXT.slice(0, 22)}`), { error: "folder" });
  assert.deepEqual(parseMegaLink("https://mega.nz/#F!AbCd12_-!abc"), { error: "folder" });
  assert.deepEqual(parseMegaLink(`https://example.com/file/AbCd12_-#${KEY_TEXT}`), { error: "invalid" });
  assert.deepEqual(parseMegaLink("https://mega.nz/file/AbCd12_-"), { error: "invalid" });
  assert.deepEqual(parseMegaLink(`https://mega.nz/file/AbCd12_-#${KEY_TEXT.slice(0, 20)}`), { error: "invalid" });
  assert.deepEqual(parseMegaLink("pas un lien"), { error: "invalid" });
  assert.ok(looksLikeMegaLink(" https://mega.nz/file/x#y"));
  assert.ok(!looksLikeMegaLink("https://www.youtube.com/watch?v=x"));
});

test("clé MEGA : moitiés combinées, compteur par bloc de 16 octets", () => {
  const { aesKey, nonce } = splitFileKey(KEY);
  assert.equal(aesKey[0], KEY[0] ^ KEY[16]);
  assert.deepEqual([...nonce], [...KEY.slice(16, 24)]);
  const c = ctrCounter(nonce, 16 * 258);
  assert.deepEqual([...c.slice(0, 8)], [...nonce]);
  assert.deepEqual([...c.slice(8)], [0, 0, 0, 0, 0, 0, 1, 2]);
});

/** Chiffre comme MEGA : AES-128-CTR, compteur = début (8 octets) + numéro de bloc. */
function megaEncrypt(plain: Uint8Array, key: Uint8Array): Uint8Array {
  const { aesKey, nonce } = splitFileKey(key);
  const cipher = createCipheriv("aes-128-ctr", aesKey, ctrCounter(nonce, 0));
  return new Uint8Array(Buffer.concat([cipher.update(plain), cipher.final()]));
}

/** Attributs chiffrés comme MEGA : « MEGA{json} » complété de zéros, AES-CBC sans remplissage. */
function megaAttributes(json: object, key: Uint8Array): string {
  const text = Buffer.from(`MEGA${JSON.stringify(json)}`, "utf8");
  const padded = Buffer.alloc(Math.ceil(text.length / 16) * 16);
  text.copy(padded);
  const cipher = createCipheriv("aes-128-cbc", splitFileKey(key).aesKey, Buffer.alloc(16)).setAutoPadding(false);
  return b64url(Buffer.concat([cipher.update(padded), cipher.final()]));
}

test("MEGA : nom du fichier déchiffré ; mauvaise clé reconnue", async () => {
  const at = megaAttributes({ n: "Épisode 12 — live.mp4", c: "x" }, KEY);
  assert.deepEqual(await decryptAttributes(at, splitFileKey(KEY).aesKey), { n: "Épisode 12 — live.mp4", c: "x" });
  const other = new Uint8Array(32).fill(9);
  assert.equal(await decryptAttributes(at, splitFileKey(other).aesKey), null);
});

test("MEGA : déchiffrement par morceaux identique au fichier d'origine", async () => {
  const plain = new Uint8Array(randomBytes(3 * 1024 * 1024 + 7));
  const encrypted = megaEncrypt(plain, KEY);
  const { aesKey, nonce } = splitFileKey(KEY);
  const dec = await MegaDecryptor.create(aesKey, nonce);
  const out: Uint8Array[] = [];
  let at = 0;
  for (const n of [5, 11, 300_001, 1_048_576, 999, 2_000_000]) {
    out.push(await dec.push(encrypted.slice(at, at + n)));
    at += n;
  }
  out.push(await dec.push(encrypted.slice(at)));
  out.push(await dec.flush());
  assert.deepEqual(Buffer.concat(out), Buffer.from(plain));
});

test("MEGA : lien complet → fichier vidéo déchiffré (serveur simulé)", async () => {
  const plain = new Uint8Array(randomBytes(1_500_000));
  const encrypted = megaEncrypt(plain, KEY);
  const calls: string[] = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push(url);
    if (url.startsWith("https://g.api.mega.co.nz/cs")) {
      assert.deepEqual(JSON.parse(String(init?.body)), [{ a: "g", g: 1, ssl: 2, p: "AbCd12_-" }]);
      return Response.json([{ s: plain.length, at: megaAttributes({ n: "clip.mp4" }, KEY), g: "https://gfs.example/dl/abc" }]);
    }
    return chunkedResponse(encrypted, { "content-length": String(encrypted.length) });
  }) as typeof fetch;

  const signal = new AbortController().signal;
  const item = await megaItemFromLink(`https://mega.nz/file/AbCd12_-#${KEY_TEXT}`, signal);
  assert.equal(item.name, "clip.mp4");
  assert.equal(item.size, plain.length);
  const progress: number[] = [];
  const file = await item.download(signal, (received) => progress.push(received));
  assert.equal(file.name, "clip.mp4");
  assert.equal(file.type, "video/mp4");
  assert.deepEqual(Buffer.from(await file.arrayBuffer()), Buffer.from(plain));
  assert.equal(progress.at(-1), plain.length);
  assert.equal(calls.length, 2);
});

test("MEGA : fichier introuvable, lien de dossier → messages clairs", async () => {
  globalThis.fetch = (async () => Response.json([-9])) as typeof fetch;
  const signal = new AbortController().signal;
  await assert.rejects(megaItemFromLink(`https://mega.nz/file/AbCd12_-#${KEY_TEXT}`, signal), {
    name: "CloudError",
    message: t.cloud.notFound,
  });
  await assert.rejects(megaItemFromLink("https://mega.nz/folder/AbCd12_-#abc", signal), { message: t.cloud.megaFolder });
});

// ---------- Téléchargement ----------

test("téléchargement : progression, type d'après l'extension, date du service", async () => {
  const data = new Uint8Array(randomBytes(200_000));
  globalThis.fetch = (async () => chunkedResponse(data, { "content-length": String(data.length) })) as typeof fetch;
  const file = await downloadFile("https://exemple/video", {
    name: "Mon live.MOV",
    type: "application/octet-stream",
    lastModified: 1234,
    signal: new AbortController().signal,
    onProgress: () => {},
  });
  assert.equal(file.type, "video/quicktime");
  assert.equal(file.lastModified, 1234);
  assert.equal(file.size, data.length);
});

test("téléchargement : coupure, trop lourd, accès refusé", async () => {
  const data = new Uint8Array(1000);
  const opts = { name: "a.mp4", type: "", signal: new AbortController().signal, onProgress: () => {} };
  globalThis.fetch = (async () => chunkedResponse(data, { "content-length": "1000" }, 600)) as typeof fetch;
  await assert.rejects(downloadFile("https://x", opts), { message: t.cloud.network });
  globalThis.fetch = (async () => chunkedResponse(data, { "content-length": String(MAX_CLOUD_BYTES + 1) })) as typeof fetch;
  await assert.rejects(downloadFile("https://x", opts), (e) => e instanceof CloudError && /4 Go/.test(e.message));
  await assert.rejects(downloadFile("https://x", { ...opts, size: MAX_CLOUD_BYTES + 1 }), CloudError);
  globalThis.fetch = (async () => new Response("non", { status: 403 })) as typeof fetch;
  await assert.rejects(downloadFile("https://x", opts), { message: t.cloud.accessDenied });
  globalThis.fetch = (async () => {
    throw new TypeError("Failed to fetch");
  }) as typeof fetch;
  await assert.rejects(downloadFile("https://x", opts), { message: t.cloud.network });
});

test("téléchargement : l'annulation n'est pas transformée en erreur", async () => {
  const ctrl = new AbortController();
  globalThis.fetch = (async (_: unknown, init?: RequestInit) => {
    ctrl.abort();
    init?.signal?.throwIfAborted();
    return new Response("");
  }) as typeof fetch;
  await assert.rejects(downloadFile("https://x", { name: "a.mp4", type: "", signal: ctrl.signal, onProgress: () => {} }), {
    name: "AbortError",
  });
});

test("type de fichier : celui du service s'il s'agit d'une vidéo, sinon l'extension", () => {
  assert.equal(videoType("a.bin", "video/webm"), "video/webm");
  assert.equal(videoType("a.mkv", ""), "video/x-matroska");
  assert.equal(videoType("a.MP4", "application/octet-stream"), "video/mp4");
  assert.equal(videoType("notes.txt", "text/plain"), "text/plain");
});

// ---------- OneDrive (PKCE) et réglages ----------

test("PKCE : empreinte SHA-256 en base64url, comme la calcule Node", async () => {
  const verifier = randomToken(32);
  assert.match(verifier, /^[\w-]{43}$/);
  assert.equal(await pkceChallenge(verifier), createHash("sha256").update(verifier).digest("base64url"));
  assert.equal(base64url(new Uint8Array([251, 255, 191])), "-_-_");
  assert.deepEqual([...base64urlDecode("-_-_")], [251, 255, 191]);
});

test("réglages : variables manquantes par service ; MEGA n'en demande aucune", () => {
  const env = { googleClientId: "id", googleApiKey: " ", googleAppId: "", microsoftClientId: "", dropboxAppKey: "k" };
  assert.deepEqual(missingSettings("google", env), ["NEXT_PUBLIC_GOOGLE_API_KEY", "NEXT_PUBLIC_GOOGLE_APP_ID"]);
  assert.deepEqual(missingSettings("onedrive", env), ["NEXT_PUBLIC_MICROSOFT_CLIENT_ID"]);
  assert.deepEqual(missingSettings("dropbox", env), []);
  assert.deepEqual(missingSettings("mega", env), []);
});
