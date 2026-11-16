import assert from "node:assert/strict";
import { test } from "node:test";
import { clipFromMoment } from "../src/lib/journey";
import { allowedSubtitles, karaokeAllowed, offerFromRow } from "../src/lib/offer";

const row = (plan: string, extra: Record<string, unknown> = {}) =>
  offerFromRow({ plan, plan_name: plan, monthly_minutes: 60, used_seconds: 0, max_video_minutes: 30, moments_per_analysis: 3, auto_framing: false, resets_at: "2026-12-01T00:00:00Z", ...extra });

test("karaoké : toutes les offres avec un compte ; sans compte ou offre inconnue non", () => {
  for (const plan of ["free", "pro", "ultra"]) assert.equal(karaokeAllowed(row(plan, { karaoke: true })), true, plan);
  // Base pas encore migrée (colonne absente) : valeur de l'offre connue (ouvert à tous).
  assert.equal(karaokeAllowed(row("free")), true);
  // Compte développeur : la base renvoie les droits Ultra.
  const dev = row("ultra", { plan_name: "Ultra (développeur)", karaoke: true, developer: true });
  assert.equal(karaokeAllowed(dev), true, "développeur");
  assert.equal(dev.developer, true);
  assert.equal(karaokeAllowed(null), false, "sans compte");
  assert.equal(karaokeAllowed(undefined), false, "offre pas encore connue");
  // Une offre peut toujours le retirer depuis la base (colonne karaoke).
  assert.equal(karaokeAllowed(row("free", { karaoke: false })), false);
});

test("karaoké verrouillé : devient classique (aperçu et export), le classique reste intact", () => {
  const cues = [{ start: 0, end: 2, text: "bonjour à tous" }];
  assert.deepEqual(allowedSubtitles({ style: "karaoke" as const, cues }, false), { style: "classic", cues });
  assert.deepEqual(allowedSubtitles({ style: "karaoke" as const, cues }, true), { style: "karaoke", cues });
  assert.deepEqual(allowedSubtitles({ style: "classic" as const, cues }, false), { style: "classic", cues });
  assert.equal(allowedSubtitles(undefined, false), undefined);
});

test("clip créé depuis un moment : karaoké seulement si l'offre le permet", () => {
  const cues = [{ start: 10, end: 12, text: "un deux" }];
  assert.equal(clipFromMoment({ start: 10, end: 40, hook: "" }, "9:16", cues).subtitles?.style, "classic");
  assert.equal(clipFromMoment({ start: 10, end: 40, hook: "" }, "9:16", cues, false).subtitles?.style, "classic");
  assert.equal(clipFromMoment({ start: 10, end: 40, hook: "" }, "9:16", cues, true).subtitles?.style, "karaoke");
});
