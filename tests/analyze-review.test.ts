/** Relecture de l'analyse approfondie (supabase/functions/analyze/review.ts) et son contrôle dans l'application. */
import { test } from "node:test";
import assert from "node:assert/strict";
import { parseReview, reviewInput } from "../supabase/functions/analyze/review";
import { applyReview, parseInsight } from "../src/lib/ai/moments";

const gemini = (body: unknown, grounding: unknown = {}) => ({
  candidates: [{ content: { parts: [{ text: JSON.stringify(body) }] }, groundingMetadata: grounding }],
  usageMetadata: { promptTokenCount: 1000, toolUsePromptTokenCount: 200, candidatesTokenCount: 100, thoughtsTokenCount: 50 },
});

test("relecture : verdicts à leur index, index inventés ignorés, sources web dédoublonnées, recherches comptées", () => {
  const r = parseReview(
    gemini(
      { moments: [{ index: 1, keep: false, issue: "Sponsor" }, { index: 0, keep: true, issue: "ignoré" }, { index: 7, keep: false, issue: "x" }], speakers: [{ name: "Lucie" }] },
      {
        webSearchQueries: ["a", "b"],
        groundingChunks: [{ web: { uri: "https://r/1", title: "exemple.fr" } }, { web: { uri: "https://r/2", title: "exemple.fr" } }, { web: { uri: "http://r/3", title: "autre.fr" } }],
      },
    ),
    2,
  )!;
  assert.deepEqual(r.verdicts, [{ keep: true, issue: "" }, { keep: false, issue: "Sponsor" }]);
  assert.deepEqual(r.sources, [{ title: "exemple.fr", url: "https://r/1" }]);
  assert.deepEqual(r.usage, { inputTokens: 1200, outputTokens: 150, searches: 2 });
  assert.equal(parseReview({ candidates: [{ content: { parts: [{ text: "pas du JSON" }] } }] }, 2), null);
});

test("relecture : seuls le début de la vidéo et le texte des passages retenus sont envoyés", () => {
  const lines = [
    { t: 2, text: "Bonjour, je suis Lucie." },
    { t: 400, text: "Phrase hors passage." },
    { t: 610, text: "Le premier jour personne n'est venu." },
  ];
  const input = reviewInput({ topic: "Une boulangerie", summary: "", references: [] }, [{ start: 605, end: 640, title: "Le jour vide" }], lines);
  assert.match(input, /Bonjour, je suis Lucie\./);
  assert.match(input, /\[0\] 605\.0–640\.0 s · titre : Le jour vide/);
  assert.match(input, /Le premier jour personne n'est venu\./);
  assert.doesNotMatch(input, /hors passage/);
});

test("application : passages écartés par la relecture retirés, jamais tous", () => {
  const a = { start: 0, review: { keep: false, issue: "x" } };
  const b = { start: 50, review: { keep: true, issue: "" } };
  const c = { start: 90 };
  assert.deepEqual(applyReview([a, b, c]), [b, c]);
  assert.deepEqual(applyReview([a]), [a], "tous écartés : la première sélection reste");
});

test("application : intervenants supposés écartés, nom venu du web sans source écarté", () => {
  const base = { topic: "Podcast", summary: "", references: [], recentTopics: [] };
  const speakers = [
    { name: "Lucie Martin", role: "animatrice", basis: "Se présente", from: "transcript", confidence: "high" },
    { name: "Tom Dupont", role: "invité", basis: "Recherche", from: "web", confidence: "medium" },
    { name: "Inconnu", role: "", basis: "", from: "web", confidence: "low" },
    { name: "", role: "l'invitée", basis: "", from: "transcript", confidence: "medium" },
  ];
  const sourced = parseInsight({ ...base, speakers, sources: [{ title: "exemple.fr", url: "https://exemple.fr/a" }, { title: "x", url: "javascript:alert(1)" }] })!;
  assert.deepEqual(sourced.speakers!.map((s) => s.name || s.role), ["Lucie Martin", "Tom Dupont", "l'invitée"]);
  assert.deepEqual(sourced.sources, [{ title: "exemple.fr", url: "https://exemple.fr/a" }]);
  const unsourced = parseInsight({ ...base, speakers, sources: [] })!;
  assert.deepEqual(unsourced.speakers!.map((s) => s.name || s.role), ["Lucie Martin", "l'invitée"]);
  assert.equal(parseInsight(base)!.speakers, undefined, "sans relecture : inchangé");
});
