/**
 * Sous-titres YouTube → transcription (étape 6.4) : choix de la piste, lecture du WebVTT,
 * nettoyage et minutage par mot.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  captionLanguage,
  captionsToTranscript,
  cleanCaptionText,
  cuesToWords,
  parseCaptionTracks,
  parseTimestamp,
  parseVtt,
  pickCaptionTrack,
  type CaptionTrack,
} from "../src/lib/youtube-captions";

const track = (id: string, language: string, trackKind: string, extra: Record<string, unknown> = {}) => ({
  id,
  snippet: { language, trackKind, name: "", status: "serving", isDraft: false, ...extra },
});

test("pistes utilisables : brouillons, pistes en traitement et sous-titres forcés écartés", () => {
  const tracks = parseCaptionTracks({
    items: [
      track("a", "fr", "standard"),
      track("b", "fr", "asr"),
      track("c", "en", "standard", { isDraft: true }),
      track("d", "en", "standard", { status: "syncing" }),
      track("e", "fr", "forced"),
      { snippet: { language: "fr", trackKind: "standard" } },
    ],
  });
  assert.deepEqual(
    tracks.map((t) => [t.id, t.kind]),
    [
      ["a", "standard"],
      ["b", "asr"],
    ],
  );
  assert.deepEqual(parseCaptionTracks(null), []);
});

test("choix de la piste : créateur avant automatique, français ou anglais avant autre langue", () => {
  const t = (id: string, language: string, kind: CaptionTrack["kind"]): CaptionTrack => ({ id, language, kind, name: "" });
  assert.equal(pickCaptionTrack([t("asr", "fr", "asr"), t("std", "fr-FR", "standard")])?.id, "std");
  assert.equal(pickCaptionTrack([t("es", "es", "standard"), t("asr", "fr", "asr")])?.id, "asr");
  assert.equal(pickCaptionTrack([t("es", "es", "standard")])?.id, "es");
  assert.equal(pickCaptionTrack([]), null);
  assert.equal(captionLanguage("fr-CA"), "fr");
  assert.equal(captionLanguage("en_US"), "en");
  assert.equal(captionLanguage("es"), null);
});

test("instants WebVTT", () => {
  assert.equal(parseTimestamp("00:01:02.500"), 62.5);
  assert.equal(parseTimestamp("1:02:03.450"), 3723.45);
  assert.equal(parseTimestamp("02:03.4"), 123.4);
  assert.ok(Number.isNaN(parseTimestamp("bonjour")));
});

test("nettoyage : bruits, musique, changements de personne, entités", () => {
  assert.equal(cleanCaptionText("[Musique] bonjour à tous ♪"), "bonjour à tous");
  assert.equal(cleanCaptionText(">> Alors, on y va ? (rires)"), "Alors, on y va ?");
  assert.equal(cleanCaptionText("- Tom &amp; Jerry"), "Tom & Jerry");
  assert.equal(cleanCaptionText("[Applaudissements]"), "");
});

test("sous-titres du créateur : phrases réparties sur leurs mots selon leur longueur", () => {
  const vtt = `WEBVTT
Kind: captions
Language: fr

1
00:00:01.000 --> 00:00:03.000
Bonjour à tous

2
00:00:03.000 --> 00:00:04.000
Oui.

3
00:00:04.000 --> 00:00:05.000
Oui.

4
00:00:06.000 --> 00:00:07.000 align:start position:0%
[Musique]
`;
  const cues = parseVtt(vtt);
  assert.deepEqual(
    cues.map((c) => c.text),
    ["Bonjour à tous", "Oui.", "Oui."],
  );
  const words = cuesToWords(cues);
  assert.deepEqual(
    words.map((w) => w.text),
    ["Bonjour", "à", "tous", "Oui.", "Oui."],
  );
  // « Bonjour » (8) + « à » (2) + « tous » (5) = 15 parts sur 2 s.
  assert.equal(words[0].start, 1);
  assert.equal(words[0].end, 2.067);
  assert.equal(words[2].end, 3);
});

test("sous-titres automatiques : minutage par mot gardé, lignes répétées écartées", () => {
  const vtt = `WEBVTT
Kind: captions
Language: fr

00:00:00.320 --> 00:00:02.310 align:start position:0%
${" "}
bonjour<00:00:00.800><c> à</c><00:00:01.200><c> tous</c>

00:00:02.310 --> 00:00:02.320 align:start position:0%
bonjour à tous
${" "}

00:00:02.320 --> 00:00:04.000 align:start position:0%
bonjour à tous
et<00:00:02.900><c> bienvenue</c>
`;
  const transcript = captionsToTranscript(vtt, { id: "x", language: "fr", kind: "asr", name: "" }, 42);
  assert.equal(transcript.language, "fr");
  assert.equal(transcript.model, "youtube-captions:asr");
  assert.equal(transcript.createdAt, 42);
  assert.deepEqual(
    transcript.words.map((w) => [w.text, w.start, w.end]),
    [
      ["bonjour", 0.32, 0.8],
      ["à", 0.8, 1.2],
      ["tous", 1.2, 2.31],
      ["et", 2.32, 2.9],
      ["bienvenue", 2.9, 4],
    ],
  );
});

test("phrases qui se chevauchent : pas de mots superposés", () => {
  const words = cuesToWords([
    { start: 0, end: 3, text: "un deux" },
    { start: 2, end: 4, text: "trois" },
  ]);
  for (let i = 1; i < words.length; i++) assert.ok(words[i].start >= words[i - 1].end - 1e-9);
  assert.equal(words[1].end, 2);
});

test("ligne vide au milieu d'un bloc, identifiants numérotés : texte gardé, identifiant ignoré", () => {
  const vtt = "WEBVTT\n\n1\n00:00:00.320 --> 00:00:02.000\n\nbonjour\n\n2\n00:00:02.000 --> 00:00:03.000\nà tous\n";
  assert.deepEqual(
    parseVtt(vtt).map((c) => c.text),
    ["bonjour", "à tous"],
  );
});
