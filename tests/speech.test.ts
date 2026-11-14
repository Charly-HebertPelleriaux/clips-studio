import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeFrames } from "../src/lib/speech/acoustics";
import { applyCuts, createCutStream } from "../src/lib/speech/cut-stream";
import { measureFrames } from "../src/lib/speech/dsp";
import { findHesitations, pauseContext, type TextWord } from "../src/lib/speech/hesitations";
import { crossfadeGains } from "../src/lib/speech/junction";
import { planCuts } from "../src/lib/speech/plan";
import { checkCut } from "../src/lib/speech/quality";
import { levelDb, SR, Track, wordsFor } from "./speech-synth";

/** Clip de 30 s : phrases, longue pause avec respiration, « euh » transcrit, pause courte, « euh » non transcrit, longue pause. */
function scene() {
  const t = new Track(30).background(0.002, 0.003);
  t.speech(0.5, 2.6).breath(3.3, 3.8).speech(4.4, 6.0);
  t.filler(6.35, 6.85);
  t.speech(7.2, 9.0).speech(9.25, 10.8);
  t.speech(12.3, 14.6).filler(15.1, 15.55).speech(15.9, 18.0);
  t.speech(18.4, 19.0).speech(20.3, 28.0);
  const words: TextWord[] = [
    ...wordsFor(0.5, 2.6, ["on", "commence", "la", "vidéo", "aujourd'hui."]),
    ...wordsFor(4.4, 6.0, ["alors", "voilà", "le", "plan,"]),
    { text: "euh", start: 6.4, end: 6.8 },
    ...wordsFor(7.2, 9.0, ["on", "va", "parler", "du", "projet"]),
    ...wordsFor(9.25, 10.8, ["et", "de", "la", "suite."]),
    ...wordsFor(12.3, 14.6, ["ensuite", "on", "verra", "les"]),
    ...wordsFor(15.9, 18.0, ["chiffres", "de", "la", "semaine."]),
    ...wordsFor(18.4, 19.0, ["Bref."]),
    ...wordsFor(20.3, 28.0, "c'est parti pour la démo complète avec tous les détails du projet et la suite.".split(" ")),
  ];
  const speech: [number, number][] = [
    [0.5, 2.6],
    [4.4, 6.0],
    [7.2, 9.0],
    [9.25, 10.8],
    [12.3, 14.6],
    [15.9, 18.0],
    [18.4, 19.0],
    [20.3, 28.0],
  ];
  return { t, words, speech };
}

const overlap = (a: { start: number; end: number }, b: [number, number]) => Math.max(0, Math.min(a.end, b[1]) - Math.max(a.start, b[0]));

test("analyse du son : parole, respiration et « euh » reconnus ; seuils adaptés au bruit de fond", () => {
  const { t } = scene();
  const a = analyzeFrames(measureFrames(t.data, SR, 0));
  const at = (x: number) => a.events.find((e) => e.start <= x && e.end > x);
  for (const x of [1, 5, 8, 10, 13, 17, 25]) assert.equal(at(x)?.kind, "speech", `parole à ${x} s`);
  assert.equal(at(3.55)?.kind, "breath", "respiration");
  assert.ok((at(6.6)?.filler ?? 0) >= 0.4, "« euh » : voyelle tenue");
  for (const x of [1, 8, 25]) assert.ok((at(x)?.filler ?? 1) < 0.2, `vraie parole à ${x} s : pas une hésitation`);
  assert.ok(a.snr > 20 && a.snr < 60, `rapport voix/bruit mesuré (${a.snr.toFixed(0)} dB)`);
  // Les bords de la parole sont retrouvés à 30 ms près.
  for (const [s, e] of [[4.4, 6.0], [20.3, 28.0]]) {
    const ev = at(s + 0.1)!;
    assert.ok(ev.start <= s + 0.03 && ev.end >= e - 0.03, `bords ${s}–${e} : ${ev.start}–${ev.end}`);
  }
});

test("coupes : pauses raccourcies (pas supprimées), respiration gardée entière, aucun mot touché", () => {
  const { t, words, speech } = scene();
  const a = analyzeFrames(measureFrames(t.data, SR, 0));
  const { cuts, report } = planCuts({ words, start: 0, end: 30, audio: a, pcm: { data: t.data, sampleRate: SR, start: 0 } });
  assert.equal(report.basis, "audio");
  // Aucune parole retirée, et une marge d'au moins 40 ms autour de chaque phrase.
  for (const c of cuts) {
    for (const s of speech) {
      assert.equal(overlap(c, s), 0, `coupe ${c.start}–${c.end} dans la parole ${s}`);
      assert.ok(c.end <= s[0] - 0.035 || c.start >= s[1] + 0.035 || c.start >= s[1] || c.end <= s[0], `marge autour de ${s}`);
    }
  }
  // Respiration : jamais coupée, même en partie.
  assert.ok(!cuts.some((c) => overlap(c, [3.3, 3.8]) > 0), "respiration gardée");
  // Pause courte entre deux phrases liées (0,25 s) : intacte.
  assert.ok(!cuts.some((c) => overlap(c, [9.0, 9.25]) > 0), "pause naturelle gardée");
  // Longue pause de fin de phrase (10,8 → 12,3 : 1,5 s) : raccourcie, mais il reste une vraie pause.
  const left = 1.5 - cuts.reduce((s, c) => s + overlap(c, [10.8, 12.3]), 0);
  assert.ok(left >= 0.4 && left <= 1.0, `pause de fin de phrase restante : ${left.toFixed(2)} s`);
  // « Euh » transcrit : retiré en entier (pas de morceau d'hésitation qui reste).
  const filler = cuts.find((c) => c.kind === "filler" && c.start <= 6.35 && c.end >= 6.85);
  assert.ok(filler, "« euh » retiré en entier");
  // Ce qui reste autour du « euh » retiré : une pause de virgule (pas des mots collés).
  const gap = 7.2 - 6.0 - (filler.end - filler.start);
  assert.ok(gap >= 0.12, `pause restante après le « euh » : ${gap.toFixed(2)} s`);
  // Coupes triées, sans chevauchement, avec un fondu enregistré.
  for (let i = 1; i < cuts.length; i++) assert.ok(cuts[i].start >= cuts[i - 1].end);
  for (const c of cuts.filter((c) => c.start > 0 && c.end < 30)) assert.ok((c.fade ?? 0) > 0);
});

test("réglages : léger ≤ équilibré ≤ intensif ; hésitations gardées si demandé ; « euh » non transcrit en « toutes »", () => {
  const { t, words, speech } = scene();
  const a = analyzeFrames(measureFrames(t.data, SR, 0));
  const pcm = { data: t.data, sampleRate: SR, start: 0 };
  const removed = (mode: "light" | "balanced" | "strong") =>
    planCuts({ words, start: 0, end: 30, audio: a, pcm, settings: { mode, hesitations: "keep" } }).cuts.reduce((s, c) => s + c.end - c.start, 0);
  const [light, balanced, strong] = [removed("light"), removed("balanced"), removed("strong")];
  assert.ok(light <= balanced + 1e-6 && balanced <= strong + 1e-6, `${light} ≤ ${balanced} ≤ ${strong}`);
  const kept = planCuts({ words, start: 0, end: 30, audio: a, pcm, settings: { hesitations: "keep" } }).cuts;
  assert.ok(!kept.some((c) => c.kind === "filler"), "hésitations gardées");
  const all = planCuts({ words, start: 0, end: 30, audio: a, pcm, settings: { hesitations: "all", mode: "strong" } });
  assert.ok(all.cuts.some((c) => c.start <= 15.1 && c.end >= 15.55), "« euh » non transcrit retiré");
  for (const c of all.cuts) for (const s of speech) assert.equal(overlap(c, s), 0, "même en intensif, aucun mot touché");
  // Intensif : jamais deux phrases collées (au moins 0,1 s entre deux paroles).
  const strongCuts = planCuts({ words, start: 0, end: 30, audio: a, pcm, settings: { mode: "strong" } }).cuts;
  for (let i = 0; i + 1 < speech.length; i++) {
    const gap = speech[i + 1][0] - speech[i][1] - strongCuts.reduce((s, c) => s + overlap(c, [speech[i][1], speech[i + 1][0]]), 0);
    assert.ok(gap >= 0.1 - 1e-6, `pause ${i} : ${gap.toFixed(3)} s`);
  }
});

test("hésitations dans le texte : rôle du mot examiné (réponse, surprise, insistance gardées)", () => {
  const w = (s: string) => s.split(" ").map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.3 }));
  const decide = (s: string, level: "clear" | "all" = "clear") => findHesitations(w(s), level).map((d) => `${d.index}:${d.kind}:${d.remove}`);
  assert.deepEqual(decide("on va euh regarder ça"), ["2:filler:true"]);
  assert.deepEqual(decide("Tu viens? Euh…"), ["2:filler:false"], "réponse hésitante à une question");
  assert.deepEqual(decide("c'était euh?! incroyable"), ["1:filler:false"], "surprise");
  assert.deepEqual(decide("Hmm. Je ne sais pas"), ["0:filler:false"], "« Hmm. » : réflexion, gardé");
  assert.deepEqual(decide("je pense hum que oui"), ["2:filler:true"], "« hum » au milieu d'une phrase");
  assert.deepEqual(decide("bah oui évidemment", "all"), ["0:filler:false"], "« bah oui » voulu");
  assert.deepEqual(decide("je je pense que oui"), ["0:repeat:true"], "bégaiement");
  assert.deepEqual(decide("nous nous sommes trompés"), [], "verbe pronominal : pas une répétition");
  assert.deepEqual(decide("c'est très très bien"), [], "insistance gardée");
  assert.deepEqual(decide("non non non"), [], "insistance gardée");
  assert.deepEqual(decide("le pro- problème est là"), ["1:false-start:false"], "faux départ : repéré, retiré seulement en « toutes »");
  assert.deepEqual(decide("le pro- problème est là", "all"), ["1:false-start:true"]);
  assert.equal(pauseContext("vidéo."), "sentence");
  assert.equal(pauseContext("plan,"), "clause");
  assert.equal(pauseContext("alors…"), "suspension");
  assert.equal(pauseContext("vraiment ?"), "question");
});

test("raccords : fondu enchaîné sans trou dans le bruit de fond, son découpé en continu = son entier", () => {
  // Bruit de fond seul : une coupe au milieu ne doit ni creuser ni gonfler l'ambiance.
  const t = new Track(6, 3).background(0.01, 0);
  const cuts = [{ start: 2, end: 3, fade: 0.025 }];
  const out = applyCuts(t.data, SR, 0, cuts);
  assert.equal(out.length, t.data.length - SR);
  const around = levelDb(out, 1.9, 2.1);
  const before = levelDb(out, 1.4, 1.9);
  assert.ok(Math.abs(around - before) < 1.5, `niveau au raccord ${around.toFixed(1)} dB contre ${before.toFixed(1)} dB`);
  let worst = Infinity;
  for (let x = 1.98; x < 2.03; x += 0.0025) worst = Math.min(worst, levelDb(out, x, x + 0.005));
  assert.ok(worst > before - 6, "pas de trou (l'ancien fondu à zéro creusait de plus de 20 dB)");
  // Gains : puissance constante pour deux ambiances indépendantes, gain constant pour un même son.
  const [a, b] = crossfadeGains(0.5, 0);
  assert.ok(Math.abs(a * a + b * b - 1) < 1e-9);
  const [c, d] = crossfadeGains(0.5, 1);
  assert.ok(Math.abs(c + d - 1) < 1e-9);
  // Export : morceaux de 1 024 échantillons aux instants légèrement imprécis = calcul d'un bloc.
  const many = [{ start: 0, end: 0.5 }, { start: 1, end: 1.4, fade: 0.06, corr: 0.8 }, { start: 3.5, end: 4.1 }, { start: 5.6, end: 6 }];
  const whole = applyCuts(t.data, SR, 0, many);
  const stream = createCutStream(many, 0, 6, SR, 1);
  let pos = 0;
  let maxDiff = 0;
  for (let p = 0; p < t.data.length; p += 1024) {
    const r = stream.push(p / SR + (p % 3 === 0 ? 0.4 / SR : -0.4 / SR), [t.data.slice(p, p + 1024)]);
    if (!r) continue;
    assert.equal(Math.round(r.time * SR), pos, "morceaux contigus");
    for (let i = 0; i < r.planes[0].length; i++) maxDiff = Math.max(maxDiff, Math.abs(r.planes[0][i] - whole[pos + i]));
    pos += r.planes[0].length;
  }
  assert.equal(pos, whole.length);
  assert.equal(maxDiff, 0);
});

test("contrôle qualité : une coupe qui toucherait la parole ou changerait l'ambiance est refusée", () => {
  const t = new Track(8, 5).background(0.002, 0);
  t.speech(1, 3).speech(5, 7);
  // Ambiance beaucoup plus forte après 4 s (un ventilateur s'allume).
  for (let i = 4 * SR; i < t.data.length; i++) t.data[i] += 0.03 * Math.sin(i * 0.37) * Math.sin(i * 0.011);
  const a = analyzeFrames(measureFrames(t.data, SR, 0));
  const pcm = { data: t.data, sampleRate: SR, start: 0 };
  const quietOnly = (k: number) => a.quiet[k] === 1;
  assert.equal(checkCut(a, pcm, { start: 2.9, end: 3.5 }, quietOnly).ok, false, "coupe dans la fin d'une phrase");
  assert.equal(checkCut(a, pcm, { start: 3.3, end: 4.6 }, quietOnly).ok, false, "ambiance trop différente");
  const ok = checkCut(a, pcm, { start: 3.2, end: 3.7 }, quietOnly);
  assert.ok(ok.ok, "coupe dans un silence homogène acceptée");
});
