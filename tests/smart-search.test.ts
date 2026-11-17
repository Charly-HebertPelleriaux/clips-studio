import assert from "node:assert/strict";
import { test } from "node:test";
import {
  checkSmartResults,
  normalizeSmartQuery,
  SMART_MAX_RESULTS,
  SMART_MAX_SPAN,
  smartCacheKey,
  smartHits,
  smartPayloadLines,
  smartQueryReady,
  smartSearchLines,
  transcriptStamp,
  type SmartLine,
} from "../src/lib/ai/smart-search";
import type { TranscriptWord } from "../src/lib/ai/transcript";
import type { SoundTrack } from "../src/lib/audio/sound-events";

/** Mots réguliers : un mot toutes les 0,4 s, à partir de `at`. */
function say(text: string, at: number): TranscriptWord[] {
  return text.split(" ").map((w, i) => ({ text: w, start: at + i * 0.4, end: at + i * 0.4 + 0.3 }));
}

const WORDS: TranscriptWord[] = [
  ...say("Bonjour à tous et bienvenue dans cette vidéo.", 0),
  ...say("Aujourd'hui je vous montre mon nouveau logiciel de montage.", 5),
  ...say("Il coûte trente euros par mois, sans engagement.", 20),
  ...say("Et franchement, mon associé a renversé son café sur le clavier.", 40),
];

test("recherche IA : lignes numérotées, coupées aux pauses, avec les indices des mots", () => {
  const lines = smartSearchLines(WORDS);
  assert.equal(lines.length, 4);
  assert.equal(lines[2].text, "Il coûte trente euros par mois, sans engagement.");
  assert.equal(lines[2].t, 20);
  // Indices des mots : la ligne couvre exactement ses mots.
  assert.equal(WORDS[lines[2].from].text, "Il");
  assert.equal(WORDS[lines[2].to].text, "engagement.");
  // Chaque mot appartient à une ligne, dans l'ordre.
  assert.equal(lines[0].from, 0);
  assert.equal(lines[3].to, WORDS.length - 1);
});

test("recherche IA : une longue tirade sans pause est coupée (140 caractères, 30 mots, 12 s au plus)", () => {
  const long = say(Array.from({ length: 80 }, (_, i) => `mot${i}`).join(" "), 0);
  const lines = smartSearchLines(long);
  assert.ok(lines.length >= 3);
  for (const l of lines) {
    assert.ok((l.text ?? "").length <= 140);
    assert.ok(l.to - l.from + 1 <= 30);
    assert.ok(l.end - l.t <= 12.5);
  }
});

/** Piste sonore : des rires nets entre 44 et 47 s, rien ailleurs. */
function laughTrack(): SoundTrack {
  const step = 0.975;
  const frames = Math.ceil(60 / step);
  const laughter = Array.from({ length: frames }, (_, i) => (i * step >= 44 && i * step <= 47 ? 80 : 0));
  return { version: 1, model: "yamnet", step, families: { laughter }, other: new Array(frames).fill(-1), otherScore: new Array(frames).fill(0), labels: [] };
}

test("recherche IA : les rires repérés deviennent une ligne à part, à leur place dans le temps", () => {
  const lines = smartSearchLines(WORDS, laughTrack());
  const sound = lines.find((l) => l.sound);
  assert.ok(sound, "une ligne de son");
  assert.equal(sound.sound, "laughter");
  assert.equal(sound.text, undefined);
  assert.ok(sound.t >= 43 && sound.t <= 45);
  // Placée après la phrase du café (commencée à 40 s), et reliée à ses mots.
  const i = lines.indexOf(sound);
  assert.equal(lines[i - 1].t, 40);
  assert.ok(sound.from >= 0 && WORDS[sound.to].start <= 49);
  // Envoyée sous forme de code, jamais de texte libre.
  assert.deepEqual(smartPayloadLines(lines)[i], { t: Math.round(sound.t * 10) / 10, sound: "laughter" });
});

test("recherche IA : demande nettoyée, seuil minimal, clé de cache insensible aux accents et majuscules", () => {
  assert.equal(normalizeSmartQuery("  Le   moment <b>où</b>  "), "Le moment b où /b");
  assert.equal(normalizeSmartQuery("x".repeat(500)).length, 200);
  assert.equal(smartQueryReady(" a "), false);
  assert.equal(smartQueryReady("prix"), true);
  const a = smartCacheKey("v.mp4|10|600", "1:42", "fr", "Trouve le moment où je parle du PRIX !");
  const b = smartCacheKey("v.mp4|10|600", "1:42", "fr", "trouve le moment ou je parle du prix");
  assert.equal(a, b);
  assert.ok(a.startsWith("ai-search|v1|fr|"));
  // Autre transcription, autre langue d'affichage : autre clé.
  assert.notEqual(a, smartCacheKey("v.mp4|10|600", "2:42", "fr", "trouve le moment ou je parle du prix"));
  assert.notEqual(a, smartCacheKey("v.mp4|10|600", "1:42", "en", "trouve le moment ou je parle du prix"));
  assert.equal(transcriptStamp({ createdAt: 7, words: [1, 2, 3] }), "7:3");
});

test("recherche IA : une ligne inexistante est écartée, un passage trop long est borné, aucun chevauchement", () => {
  const results = checkSmartResults(
    [
      { from: 2, to: 2, fit: "exact", speaker: "unverified", why: " Il   donne le prix " },
      { from: 3, to: 99, fit: "close", speaker: "none", why: "hors limites" },
      { from: -1, to: 0, fit: "close", speaker: "none", why: "négatif" },
      { from: 2, to: 3, fit: "close", speaker: "none", why: "chevauche le premier" },
      { from: 1.5, to: 2, fit: "close", speaker: "none", why: "pas un entier" },
      { from: 1, to: 0, fit: "bizarre", speaker: "quelqu'un", why: 42 },
    ],
    4,
  );
  assert.deepEqual(results, [
    { from: 2, to: 2, fit: "exact", speaker: "unverified", why: "Il donne le prix" },
    { from: 0, to: 1, fit: "close", speaker: "none", why: "" },
  ]);
  const long = checkSmartResults([{ from: 0, to: 500, fit: "exact", speaker: "none", why: "" }], 1000);
  assert.equal(long[0].to - long[0].from + 1, SMART_MAX_SPAN);
  const many = checkSmartResults(Array.from({ length: 9 }, (_, i) => ({ from: i, to: i, fit: "exact", speaker: "none", why: "" })), 20);
  assert.equal(many.length, SMART_MAX_RESULTS);
  assert.deepEqual(checkSmartResults("n'importe quoi", 4), []);
});

test("recherche IA : le passage affiché vient de la transcription (instants et texte), jamais de l'IA", () => {
  const lines = smartSearchLines(WORDS, laughTrack());
  const priceLine = lines.findIndex((l) => l.text?.startsWith("Il coûte"));
  const coffee = lines.findIndex((l) => l.text?.includes("café"));
  const soundLine = lines.findIndex((l) => l.sound);
  const hits = smartHits(
    checkSmartResults(
      [
        { from: priceLine, to: priceLine, fit: "exact", speaker: "unverified", why: "Il annonce le tarif" },
        { from: coffee, to: soundLine, fit: "exact", speaker: "none", why: "Anecdote suivie de rires" },
      ],
      lines.length,
    ),
    lines,
    WORDS,
  );
  assert.equal(hits.length, 2);
  assert.equal(hits[0].text, "Il coûte trente euros par mois, sans engagement.");
  assert.equal(hits[0].start, 20);
  assert.equal(WORDS[hits[0].from].text, "Il");
  assert.equal(hits[0].speaker, "unverified");
  assert.deepEqual(hits[1].sounds, ["laughter"]);
  assert.ok(hits[1].text.includes("café"));
  assert.ok(hits[1].end !== null && hits[1].end > 44);
});

test("recherche IA : un passage qui ne couvre aucun mot est écarté", () => {
  const lines: SmartLine[] = [{ t: 3, end: 5, sound: "applause", from: -1, to: -1 }];
  assert.deepEqual(smartHits([{ from: 0, to: 0, fit: "exact", speaker: "none", why: "" }], lines, []), []);
});
