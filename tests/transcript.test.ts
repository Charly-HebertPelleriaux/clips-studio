import assert from "node:assert/strict";
import { test } from "node:test";
import { buildCues, cuesInRange, detectLanguage, mergeChunks, normalizeLanguage, type ChunkResult, suspiciousSegments } from "../src/lib/ai/transcript";

const w = (word: string, start: number, end = start + 0.3) => ({ word, start, end });

test("langue détectée : nom anglais ou code", () => {
  assert.equal(normalizeLanguage("French"), "fr");
  assert.equal(normalizeLanguage("english"), "en");
  assert.equal(normalizeLanguage("en"), "en");
  assert.equal(normalizeLanguage("German"), null);
  assert.equal(normalizeLanguage(null), null);
});

test("assemblage des tranches : instants absolus, sans doublon dans le chevauchement", () => {
  // Tranche 1 : 0 → 12 s ; tranche 2 : 10 → 20 s (chevauchement 10-12, coupure à 11 s).
  const chunks: ChunkResult[] = [
    { start: 0, end: 12, language: "French", segments: [], words: [w("Bonjour", 1), w("à", 9.5), w("tous", 10.5), w("les", 11.4)] },
    { start: 10, end: 20, language: "French", segments: [], words: [w("tous", 0.5), w("les", 1.4), w("amis", 2)] },
  ];
  const words = mergeChunks(chunks);
  assert.deepEqual(
    words.map((x) => [x.text, +x.start.toFixed(1)]),
    [["Bonjour", 1], ["à", 9.5], ["tous", 10.5], ["les", 11.4], ["amis", 12]],
  );
});

test("les passages de silence sont ignorés (phrases inventées par la transcription)", () => {
  const chunks: ChunkResult[] = [
    {
      start: 0, end: 30, language: "French",
      segments: [{ start: 20, end: 30, noSpeech: 0.95 }],
      words: [w("Merci", 2), w("Sous-titres", 22), w("Amara.org", 23)],
    },
  ];
  assert.deepEqual(mergeChunks(chunks).map((x) => x.text), ["Merci"]);
});

test("langue majoritaire sur l'ensemble des tranches", () => {
  assert.equal(
    detectLanguage([
      { language: "French", words: [w("a", 0), w("b", 1), w("c", 2)] },
      { language: "English", words: [w("x", 0)] },
    ]),
    "fr",
  );
});

test("sous-titres : coupés aux fins de phrase, aux pauses et à la longueur", () => {
  const words = [
    { text: "Discord,", start: 0.1, end: 0.8 },
    { text: "c'est", start: 0.82, end: 0.84 },
    { text: "terminé.", start: 0.84, end: 1.38 },
    { text: "En", start: 1.38, end: 1.64 },
    { text: "tout", start: 1.64, end: 1.8 },
    { text: "cas,", start: 1.8, end: 2.14 },
    { text: "après", start: 4, end: 4.3 }, // pause de 1,9 s
  ];
  const cues = buildCues(words);
  assert.deepEqual(cues.map((c) => c.text), ["Discord, c'est terminé.", "En tout cas,", "après"]);
  assert.equal(cues[0].words?.length, 3);
  assert.equal(cues[0].end, 1.38);

  const long = Array.from({ length: 12 }, (_, i) => ({ text: "mot", start: i * 0.2, end: i * 0.2 + 0.15 }));
  assert.ok(buildCues(long).every((c) => (c.words?.length ?? 0) <= 7), "7 mots au plus");
});

test("sous-titres : jamais coupés juste après « à », « la »… ; parole rapide lisible", () => {
  const say = (text: string, step = 0.25) => text.split(" ").map((t, i) => ({ text: t, start: i * step, end: i * step + step * 0.9 }));
  const cues = buildCues(say("Hier soir je suis allé avec mes amis à la plage pour voir le coucher"));
  assert.ok(cues.every((c) => !/ (à|la|le|mes|avec|pour)$/.test(c.text)), cues.map((c) => c.text).join(" | "));
  assert.equal(cues.map((c) => c.text).join(" "), "Hier soir je suis allé avec mes amis à la plage pour voir le coucher", "aucun mot perdu");
  // Parole rapide : le sous-titre reste le temps d'être lu (17 caractères/s), 0,6 s de plus au plus.
  const read = buildCues([...say("Incroyablement rapide", 0.4), { text: "Ensuite.", start: 5, end: 5.4 }]);
  assert.ok(Math.abs(read[0].end - 21 / 17) < 1e-9, `fin ${read[0].end}`);
  const capped = buildCues([...say("Incroyablement rapide maintenant", 0.25), { text: "Ensuite.", start: 5, end: 5.4 }]);
  assert.ok(Math.abs(capped[0].end - (0.725 + 0.6)) < 1e-9, `fin ${capped[0].end}`);
  const close = buildCues([...say("Incroyablement rapide.", 0.4), { text: "Puis.", start: 0.9, end: 1.2 }]);
  assert.equal(close[0].end, 0.9, "le suivant commence : arrêt");
});

test("sous-titres d'un extrait", () => {
  const cues = [
    { start: 0, end: 2, text: "a" },
    { start: 2, end: 4, text: "b" },
    { start: 9, end: 11, text: "c" },
  ];
  assert.deepEqual(cuesInRange(cues, 3, 10).map((c) => c.text), ["b", "c"]);
});

test("phrases inventées par Whisper sur la musique ou une mire : écartées, la vraie parole gardée", () => {
  const seg = (start: number, text: string, noSpeech = 0.1) => ({ start, end: start + 2, text, noSpeech });
  const words = (start: number, text: string) =>
    text.split(" ").map((w, i) => ({ word: w, start: start + 0.2 + i * 0.3, end: start + 0.4 + i * 0.3 }));
  const merged = mergeChunks([
    {
      start: 0,
      end: 20,
      language: "en",
      segments: [seg(0, " Thank you."), seg(2, " Thank you."), seg(4, "Bonjour à tous"), seg(6, " Thank you."), seg(8, " Merci.")],
      words: [...words(0, "Thank you."), ...words(2, "Thank you."), ...words(4, "Bonjour à tous"), ...words(6, "Thank you."), ...words(8, "Merci.")],
    },
  ]);
  // « Thank you. » répété 3 fois : inventé ; « Merci. » isolé et sûr : gardé (vraie fin de vidéo).
  assert.deepEqual(merged.map((w) => w.text), ["Bonjour", "à", "tous", "Merci."]);
  assert.equal(suspiciousSegments([seg(0, "Sous-titres réalisés par la communauté d'Amara.org", 0.5)]).length, 1);
  assert.equal(suspiciousSegments([seg(0, "Merci.", 0.1)]).length, 0);
  const loop = Array.from({ length: 5 }, (_, i) => seg(i * 2, "On y va"));
  assert.equal(suspiciousSegments(loop).length, 5);
});
