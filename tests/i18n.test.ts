/**
 * Langue de l'interface : les textes suivent la langue choisie, partout (composants comme lib/),
 * et les textes enregistrés en français avec les analyses s'affichent traduits en anglais.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { getUiLanguage, section, setUiLanguage, t } from "../src/i18n";
import { en } from "../src/i18n/en";
import { fr } from "../src/i18n/fr";
import { storedHookIssue, storedMeasure, storedPenalty } from "../src/lib/ai/display";
import { ASPECT_RATIOS } from "../src/lib/edit-plan";
import { formatShortcut } from "../src/lib/shortcuts";
import { stepLock } from "../src/lib/journey";

/** Exécute `fn` en anglais, puis revient au français (langue des autres tests). */
function inEnglish(fn: () => void) {
  setUiLanguage("en");
  try {
    fn();
  } finally {
    setUiLanguage("fr");
  }
}

test("français par défaut, anglais à la demande", () => {
  assert.equal(getUiLanguage(), "fr");
  assert.equal(t.menu.settings, "Paramètres");
  inEnglish(() => assert.equal(t.menu.settings, "Settings"));
  assert.equal(t.menu.settings, "Paramètres");
});

test("les deux langues ont exactement les mêmes textes", () => {
  const keys = (o: object, prefix = ""): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      v && typeof v === "object" && !Array.isArray(v) ? keys(v, `${prefix}${k}.`) : [`${prefix}${k}`],
    );
  // Exception voulue : les pénalités enregistrées n'ont besoin d'être traduites qu'en anglais.
  const ignore = (k: string) => k.startsWith("stored.");
  assert.deepEqual(keys(fr).filter((k) => !ignore(k)).sort(), keys(en).filter((k) => !ignore(k)).sort());
});

test("une section suit la langue, y compris pour « in » et Object.keys", () => {
  const formats = section("aspects");
  assert.ok("9:16" in ASPECT_RATIOS);
  assert.deepEqual(Object.keys(formats).sort(), ["16:9", "1:1", "9:16"]);
  assert.equal(ASPECT_RATIOS["1:1"].hint, "Carré, fil Instagram");
  inEnglish(() => assert.equal(ASPECT_RATIOS["1:1"].hint, "Square, Instagram feed"));
});

test("messages de lib/ et raccourcis dans la langue choisie", () => {
  inEnglish(() => {
    assert.equal(formatShortcut("exportClip", false), "Ctrl+Enter");
    assert.equal(formatShortcut("playPause", true), "Space");
    assert.equal(stepLock("results", { hasVideo: false, clipCount: 0, status: "signed-out" })?.reason, "Import a video first");
  });
});

test("textes enregistrés en français, affichés en anglais", () => {
  assert.equal(storedPenalty("Répétitions"), "Répétitions");
  assert.equal(storedMeasure("débit 2,8 mots/s"), "débit 2,8 mots/s");
  inEnglish(() => {
    assert.equal(storedPenalty("Répétitions"), "Repetitions");
    assert.equal(storedPenalty("Inconnue"), "Inconnue");
    assert.equal(storedMeasure("débit 2,8 mots/s"), "pace 2.8 words/s");
    assert.equal(storedMeasure("1 pic d'intensité de la voix"), "1 voice intensity peak");
    assert.equal(storedMeasure("fin coupée"), "cut-off end");
    assert.equal(storedHookIssue("chiffre absent du passage (« 3 000 € »)"), "number not in the section (“3 000 €”)");
    assert.equal(storedHookIssue(undefined), "it wasn't an exact quote");
  });
});
