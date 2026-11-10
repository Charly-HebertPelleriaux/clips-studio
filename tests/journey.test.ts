import assert from "node:assert/strict";
import { test } from "node:test";
import { createClip } from "../src/lib/edit-plan";
import {
  clipFromMoment,
  destinationAfterImport,
  momentAction,
  routeAccess,
  shouldAutoDetect,
  stepLock,
} from "../src/lib/journey";

test("pages : résultats ouverts à tous, montage et export réservés aux comptes", () => {
  for (const status of ["loading", "signed-out", "signed-in"] as const) {
    assert.equal(routeAccess("/resultats", status), "allow");
  }
  for (const route of ["/studio", "/clips"] as const) {
    assert.equal(routeAccess(route, "signed-out"), "sign-in", route);
    assert.equal(routeAccess(route, "loading"), "wait", `${route} : on attend de connaître le compte`);
    assert.equal(routeAccess(route, "signed-in"), "allow", route);
  }
});

test("étapes de l'en-tête : vidéo, puis compte, puis extraits", () => {
  const base = { hasVideo: true, clipCount: 2, status: "signed-in" as const };
  assert.equal(stepLock("results", base), null);
  assert.equal(stepLock("edit", base), null);
  assert.equal(stepLock("export", base), null);
  assert.deepEqual(stepLock("results", { ...base, hasVideo: false }), { reason: "Importez d'abord une vidéo", signIn: false });
  assert.equal(stepLock("results", { ...base, status: "signed-out" }), null, "résultats visibles sans compte");
  assert.equal(stepLock("edit", { ...base, status: "signed-out" })?.signIn, true);
  assert.equal(stepLock("export", { ...base, status: "signed-out" })?.signIn, true);
  assert.equal(stepLock("export", { ...base, clipCount: 0 })?.reason, "Ajoutez d'abord un extrait");
});

test("après l'import : résultats, sauf reprise d'un projet (retour au montage)", () => {
  assert.equal(destinationAfterImport(false), "/resultats");
  assert.equal(destinationAfterImport(true), "/studio");
});

test("détection automatique : une seule fois, avec un compte, sans résultat déjà enregistré", () => {
  const ok = {
    status: "signed-in" as const,
    ready: true,
    analysis: "idle" as const,
    hasAudio: true,
    aiAvailable: true,
    alreadyStartedForVideo: false,
  };
  assert.equal(shouldAutoDetect(ok), true);
  assert.equal(shouldAutoDetect({ ...ok, status: "signed-out" }), false, "sans compte : jamais d'IA");
  assert.equal(shouldAutoDetect({ ...ok, ready: false }), false, "résultats enregistrés pas encore cherchés");
  assert.equal(shouldAutoDetect({ ...ok, analysis: "done" }), false, "déjà analysée : pas de nouvelle analyse");
  assert.equal(shouldAutoDetect({ ...ok, analysis: "error" }), false, "échec : on n'insiste pas tout seul");
  assert.equal(shouldAutoDetect({ ...ok, hasAudio: false }), false);
  assert.equal(shouldAutoDetect({ ...ok, alreadyStartedForVideo: true }), false);
});

test("choisir un moment : extrait existant, extrait qui occupe le passage, ou nouvel extrait", () => {
  const a = createClip(10, 40);
  const b = createClip(60, 90);
  const clips = [a, b];
  assert.deepEqual(momentAction({ start: 10.02, end: 39.98, hook: "" }, clips), { kind: "existing", clipId: a.id, number: 1 });
  assert.deepEqual(momentAction({ start: 70, end: 100, hook: "" }, clips), { kind: "overlap", clipId: b.id, number: 2 });
  assert.deepEqual(momentAction({ start: 40, end: 60, hook: "" }, clips), { kind: "create" });
});

test("extrait prérempli : bornes, accroche, sous-titres karaoké du passage", () => {
  const cues = [
    { start: 5, end: 9, text: "avant" },
    { start: 11, end: 14, text: "dedans" },
    { start: 38, end: 42, text: "à cheval" },
    { start: 45, end: 48, text: "après" },
  ];
  const clip = clipFromMoment({ start: 10, end: 40, hook: "  Le premier jour personne n’est venu " }, "9:16", cues, true);
  assert.equal(clip.start, 10);
  assert.equal(clip.end, 40);
  assert.equal(clip.aspect, "9:16");
  assert.deepEqual(clip.hook, { text: "Le premier jour personne n’est venu", position: "top", duration: null });
  assert.equal(clip.subtitles?.style, "karaoke");
  assert.deepEqual(clip.subtitles?.cues.map((c) => c.text), ["dedans", "à cheval"]);
  const bare = clipFromMoment({ start: 10, end: 40, hook: "" }, "1:1", null);
  assert.equal(bare.hook, undefined);
  assert.equal(bare.subtitles, undefined);
});

test("passages proposés : jamais de chevauchement (sinon le second ne peut pas être exporté)", async () => {
  const { separateMoments } = await import("../src/lib/journey");
  const out = separateMoments(
    [
      { start: 10, end: 40, score: 90 },
      { start: 35, end: 70, score: 80 }, // empiète de 5 s : raccourci à 40–70
      { start: 12, end: 38, score: 70 }, // dans le premier : écarté
      { start: 68, end: 75, score: 60 }, // raccourci à 70–75 : trop court, écarté
      { start: 100, end: 130, score: 50 },
    ],
    18,
  );
  assert.deepEqual(out.map((m) => [m.start, m.end, m.score]), [[10, 40, 90], [40, 70, 80], [100, 130, 50]]);
  for (let i = 0; i < out.length; i++)
    for (let j = i + 1; j < out.length; j++) assert.ok(out[i].end <= out[j].start || out[j].end <= out[i].start);
  assert.equal(separateMoments(out, 18, 2).length, 2, "nombre maximal");
});

test("deux passages qui se chevauchent : chacun peut devenir un extrait", async () => {
  const { separateMoments } = await import("../src/lib/journey");
  const [a, b] = separateMoments([{ start: 20, end: 55, score: 88 }, { start: 50, end: 90, score: 75 }], 18);
  const clips: ReturnType<typeof createClip>[] = [];
  for (const m of [a, b]) {
    const action = momentAction({ ...m, hook: "" }, clips);
    assert.equal(action.kind, "create", `${m.start}–${m.end} doit devenir un nouvel extrait`);
    clips.push(clipFromMoment({ ...m, hook: "" }, "9:16", null));
  }
});
