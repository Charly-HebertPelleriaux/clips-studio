import assert from "node:assert/strict";
import { test } from "node:test";
import { createClip } from "../src/lib/edit-plan";
import {
  clipFromMoment,
  momentAction,
  routeAccess,
  shouldAutoDetect,
  stepLock,
} from "../src/lib/journey";

test("pages : résultats ouverts à tous, studio réservé aux comptes", () => {
  for (const status of ["loading", "signed-out", "signed-in"] as const) {
    assert.equal(routeAccess("/resultats", status), "allow");
  }
  for (const route of ["/studio"] as const) {
    assert.equal(routeAccess(route, "signed-out"), "sign-in", route);
    assert.equal(routeAccess(route, "loading"), "wait", `${route} : on attend de connaître le compte`);
    assert.equal(routeAccess(route, "signed-in"), "allow", route);
  }
});

test("étapes de l'en-tête : vidéo, puis compte, puis un clip choisi", () => {
  const base = { hasVideo: true, clipCount: 2, status: "signed-in" as const };
  assert.equal(stepLock("results", base), null);
  assert.equal(stepLock("edit", base), null);
  assert.deepEqual(stepLock("results", { ...base, hasVideo: false }), { reason: "Importez d'abord une vidéo", signIn: false });
  assert.equal(stepLock("results", { ...base, status: "signed-out" }), null, "résultats visibles sans compte");
  assert.equal(stepLock("edit", { ...base, status: "signed-out" })?.signIn, true);
  assert.equal(stepLock("edit", { ...base, clipCount: 0 })?.reason, "Choisissez d'abord un clip");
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
  assert.deepEqual(clip.hook, { text: "Le premier jour personne n’est venu", duration: null });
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

test("passage déjà montré en grande partie par de meilleurs passages : écarté, pas raccourci", async () => {
  const { separateMoments } = await import("../src/lib/journey");
  const out = separateMoments(
    [
      { start: 0, end: 30, score: 90 },
      { start: 15, end: 45, score: 80 }, // moitié commune : écarté (avant : raccourci à 30–45)
      { start: 40, end: 70, score: 75 }, // 0 s commune avec ce qui est gardé : gardé
      { start: 24, end: 46, score: 70 }, // 6 s avec le 1er, 6 s avec le 3e : plus de la moitié, écarté
    ],
    10,
  );
  assert.deepEqual(out.map((m) => [m.start, m.end]), [[0, 30], [40, 70]]);
});

// ---------- Durée imposée : 15 à 45 s ----------

test("durée des clips : trop court → jusqu'à la fin de phrase ; trop long → pas sur une question", async () => {
  const { fitClipBounds } = await import("../src/lib/journey");
  const short = [
    { text: "mot", start: 24.5, end: 25 },
    { text: "suite", start: 25.1, end: 25.6 },
    { text: "fin.", start: 27, end: 27.5 },
  ];
  assert.equal(fitClipBounds({ start: 10, end: 18 }, 600, short).end, 27.75, "fin de phrase après 15 s");
  // 80 s de parole : une question à 39 s, une affirmation à 29 s.
  const words = Array.from({ length: 80 }, (_, i) => ({ text: i === 39 ? "vraiment ?" : i === 29 ? "fin." : "mot", start: 100 + i, end: 100.8 + i }));
  assert.equal(fitClipBounds({ start: 100, end: 180 }, 600, words).end, 129.9, "coupé après « fin. », pas sur la question");
});

test("durée des clips : trop long → coupé à la dernière fin de phrase avant 45 s", async () => {
  const { fitClipBounds } = await import("../src/lib/journey");
  // Une phrase toutes les 10 s (le dernier mot finit par un point), 80 s de parole.
  const words = Array.from({ length: 80 }, (_, i) => ({ text: i % 10 === 9 ? "fin." : "mot", start: 100 + i, end: 100.8 + i }));
  const r = fitClipBounds({ start: 100, end: 180 }, 600, words);
  assert.equal(r.start, 100);
  assert.ok(r.end - r.start <= 45 && r.end - r.start >= 15, JSON.stringify(r));
  // Mot suivant à 140 s : la marge s'arrête au milieu du silence (avant : 140,05, dans le mot suivant).
  assert.equal(r.end, 139.9, "après le point de la 4e phrase");
  // Sans transcription : 45 s pile.
  assert.deepEqual(fitClipBounds({ start: 10, end: 100 }, 600), { start: 10, end: 55 });
});

test("durée des clips : trop court → prolongé à 15 s (mot en cours terminé) ; en fin de vidéo, le début recule", async () => {
  const { fitClipBounds } = await import("../src/lib/journey");
  const words = [{ text: "longtemps", start: 24.5, end: 25.6 }];
  assert.deepEqual(fitClipBounds({ start: 10, end: 18 }, 600, words), { start: 10, end: 25.85 });
  assert.deepEqual(fitClipBounds({ start: 10, end: 18 }, 600), { start: 10, end: 25 });
  assert.deepEqual(fitClipBounds({ start: 55, end: 58 }, 60), { start: 45, end: 60 }, "fin de vidéo");
  assert.deepEqual(fitClipBounds({ start: 2, end: 6 }, 9), { start: 0, end: 9 }, "vidéo de 9 s : toute la vidéo");
  assert.deepEqual(fitClipBounds({ start: 10, end: 40 }, 600), { start: 10, end: 40 }, "déjà dans les clous : inchangé");
});

test("moments ramenés à 15–45 s puis séparés : jamais de chevauchement", async () => {
  const { fitMoments } = await import("../src/lib/journey");
  const list = [
    { start: 0, end: 90, score: 90 },
    { start: 50, end: 56, score: 80 },
    { start: 200, end: 230, score: 70 },
  ];
  const out = fitMoments(list, 600);
  for (const m of out) assert.ok(m.end - m.start >= 14 && m.end - m.start <= 45, JSON.stringify(m));
  for (const a of out) for (const b of out) if (a !== b) assert.ok(a.end <= b.start || b.end <= a.start);
  assert.deepEqual(out.map((m) => m.score).sort(), [70, 80, 90]);
  assert.deepEqual(out.find((m) => m.score === 90), { start: 0, end: 45, score: 90 });
});
