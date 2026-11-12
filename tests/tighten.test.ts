import assert from "node:assert/strict";
import { test } from "node:test";
import { createClip } from "../src/lib/edit-plan";
import {
  displayClip,
  findCuts,
  isFiller,
  outputDuration,
  outputToSource,
  removedBefore,
  skipTarget,
  sourceToOutput,
} from "../src/lib/tighten";
import { clipFromMoment } from "../src/lib/journey";

/** Phrase parlée : un mot toutes les 0,4 s à partir de `at` ; renvoie les mots et la fin. */
function say(text: string, at: number) {
  const words = text.split(" ").map((t, i) => ({ text: t, start: at + i * 0.4, end: at + i * 0.4 + 0.35 }));
  return words;
}

test("hésitations reconnues (euh, heuu, hmm, um…), pas les vrais mots (eux, heure, hum… dans « humain »)", () => {
  for (const w of ["euh", "Euh,", "heuuu", "hmm", "Hum…", "um", "uh", "mmh", "erm", "euhm"]) assert.ok(isFiller(w), w);
  for (const w of ["eux", "heure", "humain", "un", "ben", "hein", "mais"]) assert.ok(!isFiller(w), w);
});

test("silences et hésitations retirés, avec une respiration autour des mots ; jamais un mot coupé", () => {
  // Clip de 0 à 30 s : phrase, blanc, « euh », phrase, blanc de 0,3 s (gardé), phrases, blanc de fin.
  const words = [
    ...say("on est partis tôt le matin", 1),
    ...say("euh", 5.5),
    ...say("et on a marché longtemps", 7),
    ...say("vraiment très longtemps", 9.3),
    ...say("jusqu'au sommet de la montagne", 11),
    ...say("et là on a vu toute la vallée", 15),
    ...say("c'était magnifique franchement", 20),
    ...say("on y retournera", 25),
  ];
  const cuts = findCuts(words, 0, 28.5);
  const fillerCut = cuts.find((c) => c.kind === "filler")!;
  assert.ok(fillerCut.start < 5.5 && fillerCut.end > 5.85, "le « euh » est retiré");
  assert.ok(fillerCut.start >= 3.35 + 0.1 && fillerCut.end <= 7 - 0.09, "respiration gardée autour");
  for (const c of cuts) {
    for (const w of words.filter((w) => !isFiller(w.text))) {
      assert.ok(c.end <= w.start + 1e-9 || c.start >= w.end - 1e-9, `coupe ${JSON.stringify(c)} dans « ${w.text} »`);
    }
  }
  assert.ok(!cuts.some((c) => c.start > 8.9 && c.end < 9.3), "blanc de 0,3 s gardé");
  assert.ok(cuts.reduce((t, c) => t + c.end - c.start, 0) <= 28.5 * 0.35 + 1e-9, "35 % au plus (les plus longues coupes d'abord)");
  const late = Array.from({ length: 40 }, (_, i) => ({ text: "mot", start: 3 + i * 0.45, end: 3.4 + i * 0.45 }));
  assert.deepEqual(findCuts(late, 0, 21.5)[0], { start: 0, end: 2.9, kind: "silence" }, "blanc du début raccourci");
  assert.ok(cuts.some((c) => c.end === 28.5), "blanc de fin raccourci");
  for (let i = 1; i < cuts.length; i++) assert.ok(cuts[i].start >= cuts[i - 1].end, "triées, sans chevauchement");
});

test("garde-fous : silence bruyant (rires, musique) gardé ; 15 s gardées au moins ; 35 % retirés au plus", () => {
  const words = [...say("une phrase ici", 0), ...say("et une autre là", 4)];
  // Voix vers -20 dB ; blanc de 1,2 → 4 s : fort (-22 dB, des rires) ou calme (-60 dB).
  const loud = { step: 0.5, db: Array.from({ length: 40 }, (_, i) => (i >= 3 && i < 8 ? -22 : -20)) };
  const calm = { step: 0.5, db: Array.from({ length: 40 }, (_, i) => (i >= 3 && i < 8 ? -60 : -20)) };
  const inner = (cuts: ReturnType<typeof findCuts>) => cuts.filter((c) => c.start > 1 && c.end < 4);
  assert.equal(inner(findCuts(words, 0, 30, loud)).length, 0, "rires : gardés");
  assert.equal(inner(findCuts(words, 0, 30, calm)).length, 1, "vrai silence : retiré");
  // Clip de 30 s avec 25 s de blanc : on garde au moins 15 s.
  const sparse = [...say("bonjour à tous", 0), ...say("au revoir", 27)];
  const cuts = findCuts(sparse, 0, 30);
  const removed = cuts.reduce((s, c) => s + c.end - c.start, 0);
  assert.ok(30 - removed >= 15 - 1e-9 && removed <= 30 * 0.35 + 1e-9, `retiré ${removed}`);
  assert.deepEqual(findCuts([], 0, 30), [], "sans transcription : rien");
});

test("temps du clip monté : durée, correspondance dans les deux sens, saut pendant la lecture", () => {
  const clip = {
    ...createClip(10, 30, "9:16"),
    tighten: { enabled: true, cuts: [{ start: 12, end: 14, kind: "silence" as const }, { start: 20, end: 21, kind: "filler" as const }] },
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

test("sous-titres : les hésitations retirées disparaissent du texte affiché", () => {
  const words = say("alors euh on y va", 10);
  const clip = {
    ...createClip(10, 30, "9:16"),
    subtitles: { style: "karaoke" as const, cues: [{ start: 10, end: 12, text: "alors euh on y va", words }] },
    tighten: { enabled: true, cuts: [{ start: 10.36, end: 10.79, kind: "filler" as const }] },
  };
  const shown = displayClip(clip);
  assert.equal(shown.subtitles!.cues[0].text, "alors on y va");
  assert.equal(displayClip(clip), shown, "même objet tant que le clip ne change pas");
  assert.equal(displayClip({ ...clip, tighten: { ...clip.tighten, enabled: false } }).subtitles!.cues[0].text, "alors euh on y va");
});

test("clip créé depuis un moment : coupes calculées et activées si la transcription est là", () => {
  const words = [...say("on commence", 0), ...say("euh", 2), ...say("la suite arrive maintenant", 4), ...say("et ça continue encore", 12)];
  const withSpeech = clipFromMoment({ start: 0, end: 20, hook: "" }, "9:16", null, false, { words });
  assert.equal(withSpeech.tighten?.enabled, true);
  assert.ok(withSpeech.tighten!.cuts.some((c) => c.kind === "filler"));
  assert.equal(clipFromMoment({ start: 0, end: 20, hook: "" }, "9:16", null).tighten, undefined, "sans transcription");
});
