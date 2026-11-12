import assert from "node:assert/strict";
import { test } from "node:test";
import { editCueText, editedCount } from "../src/lib/subtitle-edit";
import { captionPages } from "../src/lib/video/overlays";

const cue = {
  start: 10,
  end: 12,
  text: "Il m'a dit nom, jamais.",
  words: [
    { text: "Il", start: 10, end: 10.2 },
    { text: "m'a", start: 10.2, end: 10.5 },
    { text: "dit", start: 10.5, end: 10.8 },
    { text: "nom,", start: 10.8, end: 11.2 },
    { text: "jamais.", start: 11.4, end: 11.9 },
  ],
};

test("mot corrigé : il reprend exactement le minutage du mot remplacé ; les autres ne bougent pas", () => {
  const e = editCueText(cue, "Il m'a dit non, jamais.");
  assert.equal(e.text, "Il m'a dit non, jamais.");
  assert.deepEqual(e.words, [
    { text: "Il", start: 10, end: 10.2 },
    { text: "m'a", start: 10.2, end: 10.5 },
    { text: "dit", start: 10.5, end: 10.8 },
    { text: "non,", start: 10.8, end: 11.2 },
    { text: "jamais.", start: 11.4, end: 11.9 },
  ]);
  assert.equal(e.start, 10);
  assert.equal(e.end, 12, "bornes inchangées");
});

test("mots ajoutés ou retirés : partage du temps, ordre et bornes toujours valables", () => {
  const added = editCueText(cue, "Il m'a dit non, non, jamais de la vie.");
  const w = added.words!;
  assert.equal(w.length, 9);
  for (let i = 1; i < w.length; i++) assert.ok(w[i].start >= w[i - 1].start, "ordre");
  for (const x of w) assert.ok(x.start >= 10 && x.end <= 12 && x.end >= x.start, JSON.stringify(x));
  assert.deepEqual(w[0], { text: "Il", start: 10, end: 10.2 }, "début intact");
  const removed = editCueText(cue, "Il a dit jamais");
  assert.deepEqual(removed.words!.map((x) => x.text), ["Il", "a", "dit", "jamais"]);
  assert.equal(removed.words![3].start, 11.4, "« jamais » garde son instant (majuscules et ponctuation ignorées)");
});

test("texte vide : sous-titre gardé mais plus rien à l'écran ; texte identique : rien ne change", () => {
  const empty = editCueText(cue, "   ");
  assert.equal(empty.text, "");
  assert.deepEqual(captionPages(empty, "karaoke"), []);
  assert.equal(editCueText(cue, "  Il m'a dit   nom, jamais. "), cue, "espaces seulement");
  const plain = { start: 0, end: 2, text: "bonjour a tous" };
  assert.deepEqual(editCueText(plain, "bonjour à tous"), { start: 0, end: 2, text: "bonjour à tous" }, "sans minutage mot à mot");
});

test("compte des sous-titres corrigés", () => {
  const other = { start: 12, end: 14, text: "Et voilà" };
  assert.equal(editedCount([cue, other], [cue, other]), 0);
  assert.equal(editedCount([editCueText(cue, "Il m'a dit non"), other], [cue, other]), 1);
});
