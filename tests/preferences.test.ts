/**
 * Préférences de montage : valeurs contrôlées, réglages propres à une vidéo (sans toucher aux
 * préférences générales), synchronisation avec le compte, effet sur les nouveaux clips, et
 * conservation avec le projet dans le compte.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { fromRow, toRow } from "../src/lib/cloud-projects-mapping";
import { clipFromMoment } from "../src/lib/journey";
import {
  cleanEditing,
  DEFAULT_PREFERENCES,
  editingOf,
  EDITING_KEYS,
  hookSeconds,
  syncOnSignIn,
  validHookSeconds,
  withOverride,
} from "../src/lib/preferences";
import type { ProjectRecord } from "../src/lib/project-history";
import { changeOverride } from "../src/lib/video-preferences";

test("valeurs par défaut pour un nouvel utilisateur : rien d'imposé de coûteux ni d'intrusif", () => {
  assert.equal(DEFAULT_PREFERENCES.brollAuto, false);
  assert.equal(DEFAULT_PREFERENCES.visualAnalysis, "ask");
  assert.equal(DEFAULT_PREFERENCES.removeSilences, true);
  assert.equal(DEFAULT_PREFERENCES.hookEnabled, true);
  assert.equal(DEFAULT_PREFERENCES.hookDuration, "full");
});

test("réglages relus (compte, projet) : seules les clés et valeurs connues sont gardées", () => {
  const clean = cleanEditing({
    removeSilences: false,
    tightenMode: "brutal",
    karaokeColor: "#FFD43B",
    hookDuration: "5",
    theme: "light",
    notifyExport: true,
    brollAuto: "yes",
    evil: "<script>",
  });
  assert.deepEqual(clean, { removeSilences: false, karaokeColor: "#ffd43b", hookDuration: "5" });
  assert.deepEqual(cleanEditing(null), {});
  assert.deepEqual(cleanEditing("texte"), {});
});

test("préférences de montage envoyées au compte : seulement celles du montage", () => {
  const editing = editingOf({ ...DEFAULT_PREFERENCES, theme: "light", language: "en" });
  assert.deepEqual(Object.keys(editing).sort(), [...EDITING_KEYS].sort());
  assert.equal("theme" in editing, false);
});

test("réglages d'une vidéo : appliqués par-dessus, sans toucher aux préférences générales", () => {
  const general = { ...DEFAULT_PREFERENCES };
  const before = JSON.stringify(general);
  const effective = withOverride(general, { subtitleStyle: "viral", hookDuration: "3", visualAnalysis: "on" });
  assert.equal(effective.subtitleStyle, "viral");
  assert.equal(effective.hookDuration, "3");
  // L'accord pour l'analyse visuelle se donne pour le compte, jamais pour une vidéo seule.
  assert.equal(effective.visualAnalysis, "ask");
  assert.equal(JSON.stringify(general), before);
  assert.equal(withOverride(general, null), general);
});

test("réglage changé pour une vidéo : gardé s'il diffère, retiré s'il redevient comme les générales", () => {
  let o = changeOverride(null, "tightenMode", "strong", "balanced");
  assert.deepEqual(o, { tightenMode: "strong" });
  o = changeOverride(o, "removeSilences", false, true);
  assert.deepEqual(o, { tightenMode: "strong", removeSilences: false });
  o = changeOverride(o, "tightenMode", "balanced", "balanced");
  assert.deepEqual(o, { removeSilences: false });
  assert.equal(changeOverride(o, "removeSilences", true, true), null);
  assert.equal(changeOverride(null, "visualAnalysis", "on", "ask"), null);
});

test("connexion : le compte fait foi ; compte vide → les préférences du navigateur y sont envoyées", () => {
  assert.equal(syncOnSignIn({ removeSilences: false }), "apply");
  assert.equal(syncOnSignIn({}), "upload");
  assert.equal(syncOnSignIn(null), "upload");
});

test("accroche des nouveaux clips : affichée ou non, et sa durée", () => {
  const m = { start: 10, end: 40, hook: "", hooks: ["Le premier jour personne n'est venu", "Personne n'est venu"] };
  const shown = clipFromMoment(m, "9:16", null, false, null, true, null, true, { enabled: true, duration: hookSeconds("5") });
  assert.ok(shown.hook?.text);
  assert.equal(shown.hook?.duration, 5);
  const whole = clipFromMoment(m, "9:16", null, false, null, true, null, true, { enabled: true, duration: hookSeconds("full") });
  assert.equal(whole.hook?.duration, null);
  const hidden = clipFromMoment(m, "9:16", null, false, null, true, null, true, { enabled: false, duration: null });
  assert.equal(hidden.hook?.text, "");
  // Désactivée, les idées de l'IA restent proposées dans le studio.
  assert.equal(hidden.hook?.ideas?.length, 2);
});

test("durée d'accroche personnalisée : un nombre de secondes dans les bornes, sinon ignorée", () => {
  assert.deepEqual(cleanEditing({ hookDuration: "7.5" }), { hookDuration: "7.5" });
  assert.equal(hookSeconds("7.5"), 7.5);
  for (const bad of ["0", "-2", "121", "abc", "", " ", 4]) assert.deepEqual(cleanEditing({ hookDuration: bad }), {});
  assert.equal(validHookSeconds(2.34), 2.3);
  assert.equal(validHookSeconds(NaN), null);
});

test("projet dans le compte : ses réglages propres sont gardés, contrôlés à la relecture", () => {
  const record: ProjectRecord = {
    id: "p1",
    name: "video.mp4",
    size: 10,
    duration: 60,
    language: "auto",
    defaultAspect: "9:16",
    resolution: "1080p",
    clips: [],
    exportedCount: 0,
    preferences: { subtitleStyle: "classic" },
    createdAt: 1_700_000_000_000,
    updatedAt: 1_700_000_000_000,
  };
  assert.deepEqual(fromRow(toRow(record)).preferences, { subtitleStyle: "classic" });
  const plain = { ...record };
  delete plain.preferences;
  assert.equal("preferences" in toRow(plain).data, false);
  assert.equal(fromRow(toRow(plain)).preferences, undefined);
  // Valeurs abîmées dans la base : ignorées.
  const row = toRow(record);
  row.data.preferences = { subtitleStyle: "flashy", visualAnalysis: "on" } as never;
  assert.equal(fromRow(row).preferences, undefined);
});

test("bruits parasites : désactivés par défaut ; activés, les nouveaux clips sont débruités à l'intensité choisie", () => {
  assert.equal(DEFAULT_PREFERENCES.voiceCleanup, "off");
  assert.deepEqual(cleanEditing({ voiceCleanup: "light" }), { voiceCleanup: "light" });
  assert.deepEqual(cleanEditing({ voiceCleanup: "max" }), {});
  const m = { start: 10, end: 40, hook: "" };
  assert.equal(clipFromMoment(m, "9:16", null).voice, undefined);
  assert.equal(clipFromMoment(m, "9:16", null, false, null, true, null, true, undefined, "off").voice, undefined);
  assert.deepEqual(clipFromMoment(m, "9:16", null, false, null, true, null, true, undefined, "light").voice, { enabled: true, strength: "light" });
  assert.deepEqual(clipFromMoment(m, "9:16", null, false, null, true, null, true, undefined, "normal").voice, { enabled: true, strength: "normal" });
});
