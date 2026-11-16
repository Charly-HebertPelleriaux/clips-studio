import assert from "node:assert/strict";
import { test } from "node:test";
import { claimPlayback, currentPreview, registerPreview } from "../src/lib/playback";

/** Lecteur factice : seulement ce que lib/playback.ts utilise. */
function media() {
  const m = { paused: true, pause: () => void (m.paused = true), play: () => void (m.paused = false) };
  return m as typeof m & HTMLMediaElement;
}

test("un seul aperçu joue à la fois (page Résultats)", () => {
  const a = media();
  const b = media();
  const offA = registerPreview({ media: a, toggle: () => {} });
  const offB = registerPreview({ media: b, toggle: () => {} });
  a.play();
  claimPlayback(a);
  b.play();
  claimPlayback(b);
  assert.equal(a.paused, true, "le premier s'arrête quand le second démarre");
  assert.equal(b.paused, false);
  offA();
  offB();
});

test("Espace commande l'aperçu qui joue, sinon le dernier lancé, sinon le premier", () => {
  const a = media();
  const b = media();
  const offA = registerPreview({ media: a, toggle: () => {} });
  const offB = registerPreview({ media: b, toggle: () => {} });
  assert.equal(currentPreview()?.media, a, "rien lancé : le premier");
  b.play();
  claimPlayback(b);
  assert.equal(currentPreview()?.media, b, "celui qui joue");
  b.pause();
  assert.equal(currentPreview()?.media, b, "en pause : le dernier lancé");
  offB();
  assert.equal(currentPreview()?.media, a, "retiré de la page : on revient au premier");
  offA();
  assert.equal(currentPreview(), null);
});
