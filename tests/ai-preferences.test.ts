/**
 * Préférences › IA (étape 4, 24/11) : valeurs contrôlées, durée des clips obligatoire, indications
 * envoyées à l'analyse (rien quand tout est automatique), émojis retirés à coup sûr, et mêmes formats
 * côté site et côté fonction serveur.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { FORMAT_IDS } from "../src/lib/ai/editorial";
import { CLIP_LENGTHS } from "../src/lib/edit-plan";
import { fitMoments } from "../src/lib/journey";
import { clipFromMoment } from "../src/lib/journey";
import {
  AI_FORMATS,
  aiHintsKey,
  aiHintsOf,
  cleanEditing,
  clipSecondsOf,
  DEFAULT_PREFERENCES,
  EDITING_KEYS,
} from "../src/lib/preferences";

test("préférences IA : valeurs par défaut = analyse exactement comme avant", () => {
  assert.deepEqual(aiHintsOf(DEFAULT_PREFERENCES), {});
  assert.equal(aiHintsKey(aiHintsOf(DEFAULT_PREFERENCES)), "");
  assert.deepEqual(clipSecondsOf(DEFAULT_PREFERENCES), { min: 15, max: 45 });
  for (const k of ["clipLength", "clipPace", "favoriteFormats", "hookTone", "hookEmojis"] as const) assert.ok(EDITING_KEYS.includes(k), k);
});

test("préférences IA : valeurs relues sans confiance (compte, navigateur, projet)", () => {
  const clean = cleanEditing({
    clipLength: "xlong",
    clipPace: "dynamic",
    favoriteFormats: ["humor", "nope", "storytelling", "humor", 3],
    hookTone: "punchy",
    hookEmojis: false,
  });
  assert.deepEqual(clean, { clipLength: "xlong", clipPace: "dynamic", favoriteFormats: ["storytelling", "humor"], hookTone: "punchy", hookEmojis: false });
  // Valeurs inconnues : ignorées (la préférence par défaut s'applique).
  assert.deepEqual(cleanEditing({ clipLength: "toString", clipPace: "fast", hookTone: "rage", hookEmojis: "no", favoriteFormats: "humor" }), {});
});

test("indications envoyées : seulement ce qui diffère de l'automatique ; les émojis ne demandent pas de nouvelle analyse", () => {
  const p = { ...DEFAULT_PREFERENCES, clipPace: "calm" as const, favoriteFormats: ["debate" as const], hookTone: "humor" as const, hookEmojis: false };
  assert.deepEqual(aiHintsOf(p), { pace: "calm", formats: ["debate"], tone: "humor", emojis: false });
  assert.equal(aiHintsKey(aiHintsOf(p)), "calm|debate|humor");
  assert.equal(aiHintsKey(aiHintsOf({ ...DEFAULT_PREFERENCES, hookEmojis: false })), "");
});

test("durée obligatoire : les passages sont ramenés aux bornes choisies", () => {
  assert.deepEqual(CLIP_LENGTHS.short, { min: 15, max: 30 });
  assert.deepEqual(CLIP_LENGTHS.xlong, { min: 45, max: 90 });
  const moments = [
    { start: 10, end: 70, score: 80 },
    { start: 200, end: 212, score: 70 },
  ];
  const short = fitMoments(moments, 600, [], clipSecondsOf({ clipLength: "short" }));
  assert.ok(short.every((m) => m.end - m.start >= 15 - 1e-6 && m.end - m.start <= 30 + 1e-6), JSON.stringify(short));
  const long = fitMoments(moments, 600, [], clipSecondsOf({ clipLength: "xlong" }));
  assert.ok(long.every((m) => m.end - m.start >= 45 - 1e-6 && m.end - m.start <= 90 + 1e-6), JSON.stringify(long));
});

test("émojis refusés : retirés de toutes les accroches du clip, même d'une ancienne analyse", () => {
  const m = { start: 0, end: 20, score: 80, title: "t", reason: "", hook: "Personne n'est venu 😳", hooks: ["Personne n'est venu 😳", "Le premier jour 🔥👀"] };
  const without = clipFromMoment(m as never, "9:16", null, false, null, true, null, true, { enabled: true, duration: null, emojis: false });
  assert.equal(without.hook?.text, "Personne n'est venu");
  assert.deepEqual(without.hook?.ideas, ["Personne n'est venu", "Le premier jour"]);
  const withEmojis = clipFromMoment(m as never, "9:16", null, false, null, true, null, true, { enabled: true, duration: null });
  assert.ok(/😳|🔥/.test(withEmojis.hook!.text), withEmojis.hook!.text);
});

test("mêmes formats sur le site, dans les préférences et dans la fonction serveur", () => {
  assert.deepEqual([...AI_FORMATS], [...FORMAT_IDS]);
  const server = readFileSync(new URL("../supabase/functions/analyze/index.ts", import.meta.url), "utf8");
  const block = server.slice(server.indexOf("const FORMATS"), server.indexOf("};", server.indexOf("const FORMATS")));
  const ids = [...block.matchAll(/^\s{2}(\w+):/gm)].map((x) => x[1]);
  assert.deepEqual(ids, [...AI_FORMATS]);
  // Le serveur n'accepte que des valeurs connues et écrit lui-même les consignes.
  assert.ok(server.includes("function cleanHints(") && server.includes("hintRules(hints)"));
});
