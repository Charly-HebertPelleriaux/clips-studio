import assert from "node:assert/strict";
import { test } from "node:test";
import { checkYouTubeInput, extractLinks, infoFromStatus, parseYouTubeUrl, youtubeStudioUrl } from "../src/lib/youtube";

const ID = "dQw4w9WgXcQ";

test("reconnaît les formes courantes de liens YouTube", () => {
  const forms = [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtube.com/watch?v=${ID}&t=42s&si=abc`,
    `http://m.youtube.com/watch?feature=share&v=${ID}`,
    `https://youtu.be/${ID}?si=xyz`,
    `youtu.be/${ID}`,
    `www.youtube.com/watch?v=${ID}`,
    `https://www.youtube.com/live/${ID}`,
    `https://www.youtube-nocookie.com/embed/${ID}`,
    `https://music.youtube.com/watch?v=${ID}&list=RD`,
  ];
  for (const f of forms) {
    const link = parseYouTubeUrl(f);
    assert.ok(link, f);
    assert.equal(link.id, ID, f);
    assert.equal(link.url, `https://www.youtube.com/watch?v=${ID}`, f);
  }
});

test("les Shorts gardent leur adresse de Short", () => {
  const link = parseYouTubeUrl(`https://www.youtube.com/shorts/${ID}?feature=share`);
  assert.deepEqual(link, { id: ID, kind: "short", url: `https://www.youtube.com/shorts/${ID}` });
});

test("refuse ce qui n'est pas une vidéo YouTube", () => {
  for (const f of [
    "https://www.youtube.com/playlist?list=PL123",
    "https://www.youtube.com/@RickAstleyYT",
    "https://www.youtube.com/watch?v=trop-court",
    "https://vimeo.com/123456",
    "https://evil-youtube.com/watch?v=" + ID,
    "bonjour",
    "",
  ]) {
    assert.equal(parseYouTubeUrl(f), null, f);
  }
});

test("extrait plusieurs liens d'un texte collé et classe le reste", () => {
  const text = `Voici : https://youtu.be/${ID}, https://www.youtube.com/shorts/aaaaaaaaaaa
https://vimeo.com/1 https://www.youtube.com/playlist?list=PL1 merci`;
  const r = extractLinks(text);
  assert.deepEqual(
    r.links.map((l) => l.id),
    [ID, "aaaaaaaaaaa"],
  );
  assert.deepEqual(r.rejected, [
    { text: "https://vimeo.com/1", reason: "not-youtube" },
    { text: "https://www.youtube.com/playlist?list=PL1", reason: "not-a-video" },
  ]);
  assert.equal(r.rest, "Voici : merci");
});

test("« Importer depuis YouTube » : message précis pour chaque lien refusé", () => {
  assert.deepEqual(checkYouTubeInput("  "), { ok: false, reason: "empty" });
  assert.deepEqual(checkYouTubeInput("bonjour"), { ok: false, reason: "not-a-link" });
  assert.deepEqual(checkYouTubeInput("https://vimeo.com/12345"), { ok: false, reason: "not-youtube" });
  assert.deepEqual(checkYouTubeInput("https://www.youtube.com/@chaine"), { ok: false, reason: "not-a-video" });
  assert.deepEqual(checkYouTubeInput("https://www.youtube.com/playlist?list=PL123"), { ok: false, reason: "not-a-video" });
  assert.deepEqual(checkYouTubeInput("https://www.youtube.com/watch?v=dQw4w9"), { ok: false, reason: "incomplete" });
  assert.deepEqual(checkYouTubeInput("https://youtu.be/dQw4"), { ok: false, reason: "incomplete" });
  const ok = checkYouTubeInput(` https://youtu.be/${ID}?si=x `);
  assert.ok(ok.ok && ok.link.id === ID);
});

test("disponibilité d'une vidéo selon la réponse de YouTube", () => {
  assert.equal(infoFromStatus(200), null);
  assert.deepEqual(infoFromStatus(401), { status: "unavailable", reason: "private" });
  assert.deepEqual(infoFromStatus(403), { status: "unavailable", reason: "private" });
  assert.deepEqual(infoFromStatus(404), { status: "unavailable", reason: "not-found" });
  assert.deepEqual(infoFromStatus(400), { status: "unavailable", reason: "not-found" });
  assert.deepEqual(infoFromStatus(503), { status: "network-error" });
  assert.equal(youtubeStudioUrl(ID), `https://studio.youtube.com/video/${ID}/edit`);
});
