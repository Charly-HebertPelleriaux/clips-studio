import assert from "node:assert/strict";
import { test } from "node:test";
import {
  activeLevel,
  LEVEL_ENGINE,
  LevelMeter,
  levelGainAt,
  LIMIT_DB,
  needsLevel,
  NORMALIZE_DEFAULT,
  planGain,
  rideAt,
  summarizeLevel,
  TARGET_LUFS,
  unreadableLevel,
  type LevelMeasure,
} from "../src/lib/audio/level";
import { applyGain, createLimiter, createTimedLimiter } from "../src/lib/audio/limiter";
import { analyzeFrames } from "../src/lib/speech/acoustics";
import { createCutStream } from "../src/lib/speech/cut-stream";
import { measureFrames } from "../src/lib/speech/dsp";
import { clipFromMoment } from "../src/lib/journey";
import { rng, SR, Track } from "./speech-synth";

const sine = (seconds: number, freq: number, amp: number, rate = 48000) =>
  Float32Array.from({ length: Math.round(seconds * rate) }, (_, i) => amp * Math.sin((2 * Math.PI * freq * i) / rate));

/** Mesure complète d'un son mono (avec l'analyse des silences, comme le site). */
function measureMono(data: Float32Array, rate = SR, withAnalysis = true): LevelMeasure {
  const end = data.length / rate;
  const meter = new LevelMeter(0, end);
  for (let i = 0; i < data.length; i += 1024) meter.add(0, i / rate, data.subarray(i, i + 1024), Math.min(1024, data.length - i), rate);
  const analysis = withAnalysis ? analyzeFrames(measureFrames(data, rate, 0)) : null;
  return summarizeLevel(meter.result(), analysis, [0, end]);
}

const gainDb = (db: number, data: Float32Array) => data.map((x) => x * 10 ** (db / 20));

test("sonie BS.1770 : sinus de 997 Hz à 0 dBFS sur deux canaux = 0 LUFS, sur un canal = -3 LUFS", () => {
  const s = sine(5, 997, 1);
  const stereo = new LevelMeter(0, 5);
  stereo.add(0, 0, s, s.length, 48000);
  stereo.add(1, 0, s, s.length, 48000);
  const m2 = summarizeLevel(stereo.result(), null, [0, 5]);
  assert.ok(Math.abs(m2.lufs! - 0) <= 0.1, `stéréo : ${m2.lufs}`);
  const mono = new LevelMeter(0, 5);
  mono.add(0, 0, s, s.length, 48000);
  const m1 = summarizeLevel(mono.result(), null, [0, 5]);
  assert.ok(Math.abs(m1.lufs! + 3.01) <= 0.1, `mono : ${m1.lufs}`);
  assert.ok(Math.abs(m1.peakMax) < 0.05, "crête 0 dBFS");
});

test("pondération K : les graves comptent moins, les aigus un peu plus", () => {
  const at = (f: number) => {
    const m = new LevelMeter(0, 3);
    const s = sine(3, f, 0.5);
    m.add(0, 0, s, s.length, 48000);
    return summarizeLevel(m.result(), null, [0, 3]).lufs!;
  };
  assert.ok(at(30) < at(1000) - 3, "30 Hz nettement atténué");
  assert.ok(at(5000) > at(1000) + 3, "5 kHz relevé (≈ +4 dB)");
});

test("mesure au fil du décodage : par morceaux = d'un seul tenant, et le son avant le clip ne compte pas", () => {
  const t = new Track(12).background(0.003).speech(1, 11, 160, 0.2);
  const whole = new LevelMeter(2, 10);
  whole.add(0, 0, t.data, t.data.length, SR);
  const parts = new LevelMeter(2, 10);
  for (let i = 0; i < t.data.length; i += 777) parts.add(0, i / SR, t.data.subarray(i, i + 777), Math.min(777, t.data.length - i), SR);
  const a = whole.result();
  const b = parts.result();
  assert.equal(a.power.length, 80);
  for (let k = 0; k < a.power.length; k++) assert.ok(Math.abs(a.power[k] - b.power[k]) <= 1e-9 * Math.max(1, a.power[k]));
});

test("clip parlé trop faible : gain pour atteindre -14 LUFS, mesuré sur la voix seule", () => {
  const t = new Track(30).background(0.0005);
  for (let s = 0.5; s < 29; s += 3.2) t.speech(s, s + 2.4, 150, 0.12);
  const m = measureMono(t.data);
  assert.equal(m.basis, "speech");
  const plan = planGain(m);
  assert.equal(plan.limitedBy, null);
  assert.ok(Math.abs(plan.result! - TARGET_LUFS) <= 0.2);
  // Les pauses ne font pas baisser la mesure : la même voix avec deux fois plus de silence donne la même sonie.
  const sparse = new Track(30).background(0.0005);
  for (let s = 0.5; s < 29; s += 6.4) sparse.speech(s, s + 2.4, 150, 0.12);
  const m2 = measureMono(sparse.data);
  assert.ok(Math.abs(m2.lufs! - m.lufs!) <= 1, `${m2.lufs} vs ${m.lufs}`);
});

test("clip trop fort : baissé jusqu'à -14 LUFS", () => {
  const t = new Track(20).speech(0, 20, 150, 0.9);
  const plan = planGain(measureMono(t.data));
  assert.ok(plan.gain < 0);
  assert.ok(Math.abs(plan.result! - TARGET_LUFS) <= 0.2);
});

test("bruit de fond : le gain est retenu pour ne pas le gonfler (mais le clip reste audible)", () => {
  const t = new Track(30).background(0.02);
  for (let s = 0.5; s < 29; s += 3.2) t.speech(s, s + 2.4, 150, 0.06);
  const m = measureMono(t.data);
  const plan = planGain(m);
  assert.equal(plan.limitedBy, "noise");
  assert.ok(plan.result! < TARGET_LUFS - 0.5);
  assert.ok(plan.result! >= -18.2, `au moins -18 LUFS : ${plan.result}`);
});

test("clip presque muet (bruit de pièce) : rien n'est gonflé", () => {
  const t = new Track(20).background(0.0003);
  const m = measureMono(t.data);
  const plan = planGain(m);
  assert.equal(plan.limitedBy, "quiet");
  assert.equal(plan.gain, 0);
  assert.deepEqual(m.ride, []);
  assert.equal(activeLevel({ start: 0, end: 20, level: { enabled: true, measure: m } }), null, "son rendu tel quel");
});

test("voix très contrastée (crêtes fortes) : le limiteur ne retient que les crêtes isolées", () => {
  const rand = rng(3);
  const data = new Float32Array(SR * 20);
  const t = new Track(20).speech(0, 20, 150, 0.02);
  data.set(t.data);
  // Claquements très forts réguliers : le gain est réduit pour ne pas les écraser tous.
  for (let k = 0; k < 40; k++) {
    const at = Math.floor(rand() * (data.length - 200));
    for (let i = 0; i < 100; i++) data[at + i] += 0.9 * Math.sin(i / 3) * (1 - i / 100);
  }
  const m = measureMono(data);
  const plan = planGain(m);
  assert.equal(plan.limitedBy, "peaks");
  assert.ok(m.peakMax + plan.gain <= LIMIT_DB + 8 + 0.1);
});

test("correction lente : un passage nettement plus fort est rapproché, en douceur, sans toucher au reste", () => {
  const t = new Track(40).background(0.0005).speech(0, 15, 150, 0.08).speech(15, 22, 150, 0.4).speech(22, 40, 150, 0.08);
  const m = measureMono(t.data);
  assert.ok(m.ride.length > 0);
  assert.ok(rideAt(m.ride, 18.5) < -2, `passage fort baissé : ${rideAt(m.ride, 18.5)}`);
  assert.ok(Math.abs(rideAt(m.ride, 5)) < 0.3 && Math.abs(rideAt(m.ride, 33)) < 0.3, "le reste n'est pas touché");
  for (let s = 0; s < 40; s += 0.05) assert.ok(Math.abs(rideAt(m.ride, s + 0.05) - rideAt(m.ride, s)) <= 3 * 0.05 + 0.11, "3 dB/s au plus");
  // Écart normal de la voix (moins de 4 LU) : aucune correction.
  const calm = new Track(30).background(0.0005).speech(0, 10, 150, 0.08).speech(10, 20, 150, 0.12).speech(20, 30, 150, 0.08);
  assert.deepEqual(measureMono(calm.data).ride, []);
});

test("limiteur : aucune crête au-dessus du plafond, son intact sous le plafond, aucun échantillon perdu", () => {
  const rand = rng(9);
  const rate = 48000;
  const loud = [Float32Array.from({ length: rate * 3 }, () => (rand() * 2 - 1) * 2), Float32Array.from({ length: rate * 3 }, () => (rand() * 2 - 1) * 1.3)];
  const lim = createLimiter(rate, 2);
  const out: Float32Array[][] = [];
  for (let i = 0; i < loud[0].length; i += 1000) out.push(lim.push(loud.map((p) => p.subarray(i, i + 1000))));
  out.push(lim.flush());
  const ceiling = 10 ** (LIMIT_DB / 20);
  const total = out.reduce((s, o) => s + o[0].length, 0);
  assert.equal(total, loud[0].length, "autant d'échantillons qu'en entrée");
  for (const o of out) for (const p of o) for (const x of p) assert.ok(Math.abs(x) <= ceiling + 1e-7);

  const quiet = [sine(1, 440, 0.3, rate)];
  const l2 = createLimiter(rate, 1);
  const y = [...l2.push(quiet)[0], ...l2.flush()[0]];
  assert.equal(y.length, quiet[0].length);
  for (let i = 0; i < y.length; i++) assert.ok(Math.abs(y[i] - quiet[0][i]) < 1e-6, "sous le plafond : rien ne change");
});

test("limiteur : le gain descend avant la crête (anticipation) et ne saute jamais (pas de clic)", () => {
  const rate = 48000;
  const x = sine(1, 200, 0.3, rate);
  for (let i = 24000; i < 24480; i++) x[i] *= 4; // crête soudaine de 10 ms
  const lim = createLimiter(rate, 1);
  const y = [...lim.push([x])[0], ...lim.flush()[0]];
  const gain = (i: number) => (Math.abs(x[i]) > 0.05 ? y[i] / x[i] : NaN);
  assert.ok(gain(23900) < 0.999 || gain(23950) < 0.999 || gain(23990) < 0.999, "réduction commencée avant la crête");
  assert.ok(gain(23000) > 0.999, "loin avant : intact");
  let prev = 1;
  for (let i = 20000; i < 30000; i++) {
    const g = gain(i);
    if (Number.isNaN(g)) continue;
    assert.ok(Math.abs(g - prev) < 0.02, `pas de saut de gain à ${i}`);
    prev = g;
  }
});

test("export : gain + coupes + limiteur gardent la synchronisation et tous les échantillons", () => {
  const rate = 16000;
  const t = new Track(10).background(0.002).speech(0, 4, 150, 0.1).speech(5.2, 10, 150, 0.1);
  const cuts = [{ start: 4.2, end: 5.0, kind: "silence" as const }];
  const m = measureMono(t.data);
  const plan = planGain(m);
  const stream = createCutStream(cuts, 0, 10, rate, 1);
  const limiter = createTimedLimiter(rate, 1);
  const chunks: { time: number; n: number }[] = [];
  let expected = 0;
  for (let i = 0; i < t.data.length; i += 1024) {
    const piece = [t.data.slice(i, i + 1024)];
    const a = i / rate;
    applyGain(piece, 10 ** (levelGainAt(m, plan, a) / 20), 10 ** (levelGainAt(m, plan, a + piece[0].length / rate) / 20));
    const out = stream.push(a, piece);
    if (out) {
      expected += out.planes[0].length;
      for (const c of limiter.push(out.time, out.planes)) chunks.push({ time: c.time, n: c.planes[0].length });
    }
  }
  for (const c of limiter.flush()) chunks.push({ time: c.time, n: c.planes[0].length });
  const total = chunks.reduce((s, c) => s + c.n, 0);
  assert.equal(total, expected, "aucun échantillon perdu");
  assert.equal(chunks[0].time, 0);
  for (let k = 1; k < chunks.length; k++) assert.ok(Math.abs(chunks[k].time - (chunks[k - 1].time + chunks[k - 1].n / rate)) < 1e-9, "morceaux contigus, instants exacts");
  assert.ok(Math.abs(total / rate - 9.2) < 0.01, "durée du clip monté");
});

test("règles du clip : activée par défaut, mesure à refaire si les bornes ou la version changent", () => {
  const measure: LevelMeasure = { ...unreadableLevel([0, 30]), lufs: -20, noise: -60, peak95: -10, peakMax: -6 };
  assert.equal(NORMALIZE_DEFAULT, true);
  assert.equal(needsLevel({ start: 0, end: 30 }), true, "ancien clip : mesure à faire");
  assert.equal(needsLevel({ start: 0, end: 30, level: { enabled: true, measure } }), false);
  assert.equal(needsLevel({ start: 0, end: 31, level: { enabled: true, measure } }), true, "bornes changées");
  assert.equal(needsLevel({ start: 0, end: 30, level: { enabled: true, measure: { ...measure, engine: LEVEL_ENGINE - 1 } } }), true);
  assert.equal(needsLevel({ start: 0, end: 30, level: { enabled: false } }), false, "désactivée : rien à mesurer");
  assert.equal(activeLevel({ start: 0, end: 30, level: { enabled: false, measure } }), null);
  assert.equal(activeLevel({ start: 0, end: 30, level: { enabled: true, measure } })?.plan.gain, 6);
  assert.equal(activeLevel({ start: 0, end: 30, level: { enabled: true, measure: unreadableLevel([0, 30]) } }), null, "son illisible : tel quel");
});

test("nouveau clip depuis un moment : volume harmonisé selon les Paramètres", () => {
  assert.deepEqual(clipFromMoment({ start: 0, end: 20, hook: "" }, "9:16", null).level, { enabled: true });
  assert.deepEqual(clipFromMoment({ start: 0, end: 20, hook: "" }, "9:16", null, false, null, true, null, false).level, { enabled: false });
});

test("mesure fidèle au son réel : un même clip plus fort de 6 dB mesure 6 LU de plus", () => {
  const t = new Track(20).background(0.001).speech(0.5, 19.5, 170, 0.15);
  const a = measureMono(t.data);
  const b = measureMono(gainDb(6, t.data));
  assert.ok(Math.abs(b.lufs! - a.lufs! - 6) <= 0.15);
  assert.ok(Math.abs(planGain(a).result! - planGain(b).result!) <= 0.2, "même résultat après normalisation");
});
