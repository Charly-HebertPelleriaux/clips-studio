import assert from "node:assert/strict";
import { test } from "node:test";
import { createClip, type Clip, type Tighten } from "../src/lib/edit-plan";
import {
  activeCuts,
  displayClip,
  findCuts,
  isFiller,
  needsTightening,
  outputDuration,
  outputToSource,
  pendingTighten,
  removedBefore,
  skipTarget,
  sourceToOutput,
  TIGHTEN_ENGINE,
  tighteningPending,
} from "../src/lib/tighten";
import { clipFromMoment } from "../src/lib/journey";

/** Phrase parlée : un mot toutes les 0,4 s à partir de `at`. */
function say(text: string, at: number) {
  return text.split(" ").map((t, i) => ({ text: t, start: at + i * 0.4, end: at + i * 0.4 + 0.35 }));
}

/** Coupes vérifiées sur le son (moteur actuel) pour un clip. */
const checked = (cuts: Tighten["cuts"], enabled = true, range?: [number, number]): Tighten => ({
  enabled,
  cuts,
  engine: TIGHTEN_ENGINE,
  basis: "audio",
  ...(range ? { range } : {}),
});

test("hésitations reconnues (euh, heuu, hmm, um…), pas les vrais mots (eux, heure, humain, ben…)", () => {
  for (const w of ["euh", "Euh,", "heuuu", "hmm", "Hum…", "um", "uh", "mmh", "erm", "euhm"]) assert.ok(isFiller(w), w);
  for (const w of ["eux", "heure", "humain", "un", "ben", "hein", "mais"]) assert.ok(!isFiller(w), w);
});

test("sans le son (repli) : seules les longues pauses sont raccourcies, avec de larges marges ; aucune hésitation retirée", () => {
  const words = [
    ...say("on est partis tôt le matin.", 1),
    ...say("euh", 4.5),
    ...say("et on a marché longtemps", 5.5),
    ...say("vraiment très longtemps.", 7.8), // blanc de 0,35 s : gardé
    ...say("jusqu'au sommet de la montagne.", 11), // blanc de 2 s : raccourci
    ...say("et là on a vu la vallée", 16),
    ...say("c'était magnifique franchement", 20),
    ...say("on y retournera.", 25),
  ];
  const cuts = findCuts(words, 0, 28.5);
  assert.ok(!cuts.some((c) => c.kind === "filler"), "aucune hésitation retirée sans le son");
  for (const c of cuts) {
    for (const w of words.filter((w) => !isFiller(w.text))) {
      assert.ok(c.end <= w.start - 0.18 || c.start >= w.end + 0.2, `coupe ${JSON.stringify(c)} trop près de « ${w.text} »`);
    }
  }
  assert.ok(!cuts.some((c) => c.start > 9.2 && c.end < 9.8), "blanc court gardé");
  const long = cuts.find((c) => c.start > 9 && c.end < 11);
  assert.ok(long, "longue pause raccourcie");
  assert.ok(11 - 9.35 - (long.end - long.start) >= 0.45, "il reste une vraie pause");
  for (let i = 1; i < cuts.length; i++) assert.ok(cuts[i].start >= cuts[i - 1].end, "triées, sans chevauchement");
  assert.deepEqual(findCuts([], 0, 30), [], "sans transcription : rien");
  // Volume mesuré : un « blanc » bruyant (rires, musique) n'est pas raccourci.
  const sparse = [...say("une phrase ici.", 0), ...say("et une autre là.", 4)];
  const loud = { step: 0.5, db: Array.from({ length: 60 }, (_, i) => (i >= 3 && i < 8 ? -22 : -20)) };
  const calm = { step: 0.5, db: Array.from({ length: 60 }, (_, i) => (i >= 3 && i < 8 ? -60 : -20)) };
  const inner = (c: ReturnType<typeof findCuts>) => c.filter((x) => x.start > 1 && x.end < 4);
  assert.equal(inner(findCuts(sparse, 0, 30, loud)).length, 0, "rires : gardés");
  assert.equal(inner(findCuts(sparse, 0, 30, calm)).length, 1, "vrai silence : raccourci");
});

test("temps du clip monté : durée, correspondance dans les deux sens, saut pendant la lecture", () => {
  const clip = {
    ...createClip(10, 30, "9:16"),
    tighten: checked([
      { start: 12, end: 14, kind: "silence" as const },
      { start: 20, end: 21, kind: "filler" as const },
    ]),
  };
  assert.equal(outputDuration(clip), 17);
  assert.equal(removedBefore(clip.tighten.cuts, 25), 3);
  assert.equal(sourceToOutput(clip, 15), 3);
  assert.equal(sourceToOutput(clip, 13), 2, "dans une coupe : au point de coupe");
  assert.equal(outputToSource(clip, 3), 15);
  assert.equal(outputToSource(clip, 9), 22);
  for (const o of [0, 1.5, 4, 8.99, 12, 17]) assert.ok(Math.abs(sourceToOutput(clip, outputToSource(clip, o)) - o) < 1e-9, String(o));
  assert.equal(skipTarget(clip, 12.5), 14);
  assert.equal(skipTarget(clip, 11.98, 0.03), 14, "juste avant la coupe");
  assert.equal(skipTarget(clip, 15), null);
  const off = { ...clip, tighten: { ...clip.tighten, enabled: false } };
  assert.equal(outputDuration(off), 20, "désactivé : rien n'est retiré");
  assert.equal(skipTarget(off, 12.5), null);
});

test("coupes appliquées seulement une fois vérifiées sur le son par la version actuelle", () => {
  const cuts = [{ start: 12, end: 14, kind: "silence" as const }];
  const base = createClip(10, 30, "9:16");
  const old: Clip = { ...base, tighten: { enabled: true, cuts } }; // ancienne version (texte seul)
  assert.deepEqual(activeCuts(old), [], "anciennes coupes ignorées");
  assert.ok(needsTightening(old) && tighteningPending(old), "recalculées");
  const pending: Clip = { ...base, tighten: pendingTighten(true) };
  assert.equal(outputDuration(pending), 20, "en attente : rien n'est retiré");
  assert.ok(needsTightening(pending));
  const done: Clip = { ...base, tighten: checked(cuts, true, [10, 30]) };
  assert.equal(outputDuration(done), 18);
  assert.ok(!needsTightening(done), "à jour");
  assert.ok(needsTightening({ ...done, end: 25 }), "bornes changées : recalcul");
  assert.deepEqual(activeCuts({ ...done, start: 13 }), [], "une coupe hors du clip n'est pas appliquée");
  const text: Clip = { ...base, tighten: { ...checked(cuts, true, [10, 30]), basis: "text" } };
  assert.equal(outputDuration(text), 18, "repli d'après le texte : appliqué");
});

test("sous-titres : les hésitations retirées disparaissent du texte affiché", () => {
  const words = say("alors euh on y va", 10);
  const clip = {
    ...createClip(10, 30, "9:16"),
    subtitles: { style: "karaoke" as const, cues: [{ start: 10, end: 12, text: "alors euh on y va", words }] },
    tighten: checked([{ start: 10.36, end: 10.79, kind: "filler" as const }]),
  };
  const shown = displayClip(clip);
  assert.equal(shown.subtitles!.cues[0].text, "alors on y va");
  assert.equal(displayClip(clip), shown, "même objet tant que le clip ne change pas");
  assert.equal(displayClip({ ...clip, tighten: { ...clip.tighten, enabled: false } }).subtitles!.cues[0].text, "alors euh on y va");
});

test("clip créé depuis un moment : silences et hésitations activés, calcul d'après le son en attente", () => {
  const words = [...say("on commence", 0), ...say("euh", 2), ...say("la suite arrive maintenant", 4), ...say("et ça continue encore", 12)];
  const withSpeech = clipFromMoment({ start: 0, end: 20, hook: "" }, "9:16", null, false, { words }, true, { mode: "strong" });
  assert.equal(withSpeech.tighten?.enabled, true);
  assert.deepEqual(withSpeech.tighten?.cuts, [], "rien n'est retiré avant l'analyse du son");
  assert.equal(withSpeech.tighten?.settings?.mode, "strong");
  assert.ok(needsTightening(withSpeech));
  assert.equal(clipFromMoment({ start: 0, end: 20, hook: "" }, "9:16", null, false, { words }, false).tighten?.enabled, false, "option désactivée dans les Paramètres");
  assert.equal(clipFromMoment({ start: 0, end: 20, hook: "" }, "9:16", null).tighten, undefined, "sans transcription");
});
