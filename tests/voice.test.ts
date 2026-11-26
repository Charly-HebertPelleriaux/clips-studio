import assert from "node:assert/strict";
import { test } from "node:test";
import { denoise, detectClicks, frameSize, realSpectrum, windEnvelope, MAX_REDUCTION } from "../src/lib/audio/denoise";
import { planGain, type LevelMeasure } from "../src/lib/audio/level";
import {
  activeVoice,
  effectiveLevel,
  levelAfterVoice,
  needsVoiceMeasure,
  voiceMeasureCurrent,
  voiceVerdict,
  VOICE_ENGINE,
  type ClipVoice,
  type DenoiseReport,
} from "../src/lib/audio/voice";
import { fillProcessed, type VoiceAudio } from "../src/lib/audio/voice-audio";

const R = 48000;

/** Générateur pseudo-aléatoire reproductible (distribution normale). */
function gauss(seed: number) {
  let s = seed >>> 0 || 1;
  const u = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return (s + 0.5) / 4294967296;
  };
  return () => Math.sqrt(-2 * Math.log(u())) * Math.cos(2 * Math.PI * u());
}

/**
 * « Voix » de synthèse : voyelles harmoniques (hauteur qui monte et descend, comme une intonation)
 * de 0,6 s séparées de pauses de 0,4 s, plus une « consonne » sifflante (bruit 4–9 kHz) avant chaque
 * voyelle. Niveau ≈ -26 dBFS.
 */
function voice(seconds: number, f0 = 120) {
  const n = Math.round(seconds * R);
  const x = new Float32Array(n);
  const hiss = gauss(7);
  let phase = 0;
  for (let i = 0; i < n; i++) {
    const t = i / R;
    const cyc = t % 1;
    if (cyc >= 0.1 && cyc < 0.7) {
      const env = Math.sin((Math.PI * (cyc - 0.1)) / 0.6);
      const f = f0 * (1 + 0.15 * Math.sin(2 * Math.PI * 0.7 * t));
      phase += (2 * Math.PI * f) / R;
      let v = 0;
      for (let h = 1; h <= 20; h++) v += Math.sin(h * phase) / h;
      x[i] = 0.05 * env * v;
    } else if (cyc >= 0.04 && cyc < 0.1) {
      // Consonne : bruit aigu (filtrage grossier par différence).
      x[i] = 0.02 * (hiss() - hiss()) * Math.sin((Math.PI * (cyc - 0.04)) / 0.06);
    }
  }
  return x;
}

function white(n: number, rms: number, seed = 3) {
  const g = gauss(seed);
  return Float32Array.from({ length: n }, () => rms * g());
}

const add = (a: Float32Array, b: Float32Array) => a.map((v, i) => v + b[i]);
const energy = (x: Float32Array, from = 0, to = x.length) => {
  let s = 0;
  for (let i = from; i < to; i++) s += x[i] * x[i];
  return s;
};
const dB = (v: number) => 10 * Math.log10(v);

/** Énergie des pauses (fin de chaque seconde) et des voyelles (cœur de chaque voyelle). */
function parts(x: Float32Array) {
  let pause = 0;
  let vowel = 0;
  for (let s = 0; s + 1 <= x.length / R; s++) {
    pause += energy(x, Math.round((s + 0.78) * R), Math.round((s + 0.98) * R));
    vowel += energy(x, Math.round((s + 0.25) * R), Math.round((s + 0.55) * R));
  }
  return { pause, vowel };
}

test("FFT réelle : identique à une transformée de Fourier directe", () => {
  const n = 128;
  const x = Float64Array.from({ length: n }, (_, i) => Math.sin(i * 0.37) + 0.3 * Math.cos(i * 2.1) + (i % 7) * 0.05);
  const { re, im } = realSpectrum(x);
  for (let k = 0; k <= n / 2; k++) {
    let a = 0;
    let b = 0;
    for (let j = 0; j < n; j++) {
      a += x[j] * Math.cos((2 * Math.PI * k * j) / n);
      b -= x[j] * Math.sin((2 * Math.PI * k * j) / n);
    }
    assert.ok(Math.abs(a - re[k]) < 1e-9 && Math.abs(b - im[k]) < 1e-9, `case ${k}`);
  }
});

test("son propre (bruit inaudible) : rendu à l'identique, entrée non modifiée, même longueur et mêmes canaux", async () => {
  const left = add(voice(4), white(4 * R, 1e-5));
  const right = left.map((v) => v * 0.6);
  const copy = left.slice();
  const r = await denoise([left, right], R, { strength: "normal" });
  assert.equal(r.planes.length, 2);
  assert.equal(r.planes[0].length, left.length);
  assert.deepEqual(left, copy);
  let err = 0;
  for (let i = 0; i < left.length; i++) err = Math.max(err, Math.abs(r.planes[0][i] - left[i]), Math.abs(r.planes[1][i] - right[i]));
  assert.ok(err < 1e-4, `écart ${err}`);
  assert.equal(r.report.reduction, 0);
});

test("bruit de fond constant : baissé entre les mots, sans dépasser la limite, voix gardée", async () => {
  const got: Partial<Record<keyof typeof MAX_REDUCTION, number>> = {};
  for (const strength of ["light", "normal", "strong"] as const) {
    const clean = voice(8);
    const noisy = add(clean, white(8 * R, 0.004));
    const r = await denoise([noisy], R, { strength });
    const before = parts(noisy);
    const after = parts(r.planes[0]);
    const reduction = dB(before.pause / after.pause);
    got[strength] = reduction;
    // Forte : pauses de 0,34 s trop courtes pour atteindre sa limite ; nettement plus que Normale.
    if (strength === "strong") assert.ok(reduction > got.normal! + 2, `strong : ${reduction.toFixed(1)} dB contre ${got.normal!.toFixed(1)} dB`);
    else assert.ok(reduction > MAX_REDUCTION[strength] - 4, `${strength} : bruit baissé de ${reduction.toFixed(1)} dB`);
    assert.ok(reduction < MAX_REDUCTION[strength] + 1.5, `${strength} : jamais plus que la limite (${reduction.toFixed(1)} dB)`);
    const vowel = dB(after.vowel / parts(clean).vowel);
    assert.ok(Math.abs(vowel) < 1, `${strength} : voix ${vowel.toFixed(2)} dB`);
    assert.ok(r.report.reduction > 4 && Math.abs(r.report.speechChange) < 1.5, JSON.stringify(r.report));
    assert.ok(r.report.kinds.includes("hiss"), JSON.stringify(r.report.kinds));
  }
});

test("consonnes et intonation : la sifflante garde son énergie, aucune coupure dans la voyelle", async () => {
  const clean = voice(6);
  const noisy = add(clean, white(6 * R, 0.002, 11));
  const out = (await denoise([noisy], R, { strength: "normal" })).planes[0];
  // Consonnes (40–100 ms de chaque seconde) : écart à la consonne propre ≤ 1,5 dB.
  let cIn = 0;
  let cOut = 0;
  for (let s = 0; s < 6; s++) {
    cIn += energy(clean, Math.round((s + 0.05) * R), Math.round((s + 0.09) * R));
    cOut += energy(out, Math.round((s + 0.05) * R), Math.round((s + 0.09) * R));
  }
  assert.ok(Math.abs(dB(cOut / cIn)) < 1.5, `consonnes ${dB(cOut / cIn).toFixed(2)} dB`);
  // Pas de trou : chaque tranche de 20 ms de voyelle garde au moins -2 dB de son énergie propre.
  for (let s = 0; s < 6; s++) {
    for (let a = s + 0.2; a < s + 0.6; a += 0.02) {
      const e = dB(energy(out, Math.round(a * R), Math.round((a + 0.02) * R)) / energy(clean, Math.round(a * R), Math.round((a + 0.02) * R)));
      assert.ok(e > -2, `voyelle à ${a.toFixed(2)} s : ${e.toFixed(2)} dB`);
    }
  }
});

test("aucun retard : le son traité est aligné au sample près sur l'original", async () => {
  const clean = voice(4);
  const noisy = add(clean, white(4 * R, 0.003));
  const out = (await denoise([noisy], R, { strength: "normal" })).planes[0];
  let best = -Infinity;
  let lag = 99;
  for (let l = -20; l <= 20; l++) {
    let c = 0;
    for (let i = R; i < 3 * R; i++) c += out[i] * clean[i + l];
    if (c > best) {
      best = c;
      lag = l;
    }
  }
  assert.equal(lag, 0);
});

test("même gain sur tous les canaux : l'image stéréo ne bouge pas", async () => {
  const left = add(voice(4), white(4 * R, 0.003));
  const right = left.map((v) => v * 0.5);
  const r = await denoise([left, right], R, { strength: "normal" });
  for (let i = 0; i < left.length; i += 997) assert.ok(Math.abs(r.planes[1][i] - 0.5 * r.planes[0][i]) < 1e-6);
});

test("petits parasites : clics repérés et bouchés ; une voix propre n'en a aucun", async () => {
  const clean = voice(4);
  assert.equal(detectClicks(clean, R).length, 0);
  const clicked = clean.slice();
  const at = [0.3, 1.45, 2.32, 3.6].map((s) => Math.round(s * R));
  for (const p of at) for (let k = 0; k < 6; k++) clicked[p + k] += (k % 2 ? -1 : 1) * 0.4 * Math.exp(-k / 2);
  const found = detectClicks(clicked, R);
  assert.equal(found.length, at.length);
  const out = (await denoise([clicked], R, { strength: "light" })).planes[0];
  for (const p of at) {
    const peak = Math.max(...Array.from(out.subarray(p - 5, p + 10), Math.abs));
    const ref = Math.max(...Array.from(clean.subarray(p - 5, p + 10), Math.abs));
    assert.ok(peak < ref + 0.05, `clic à ${p} : ${peak.toFixed(3)}`);
  }
});

test("vent : les bouffées de graves sont reconnues, pas une voix grave", async () => {
  const n = 6 * R;
  const g = gauss(5);
  // Vent : bruit très grave (intégré) par bouffées de 0,5 s toutes les 1,5 s.
  const wind = new Float32Array(n);
  let y = 0;
  for (let i = 0; i < n; i++) {
    y = 0.995 * y + 0.02 * g();
    const gust = (i / R) % 1.5 < 0.5 ? 1 : 0.03;
    wind[i] = y * gust;
  }
  const frames = (x: Float32Array) => Math.floor((x.length - 1 + frameSize(R) * 0.75) / (frameSize(R) / 4)) + 1;
  const center = (t: number) => t * (frameSize(R) / 4) - frameSize(R) * 0.75 + frameSize(R) / 2;
  const share = (w: Float32Array) => w.filter((v) => v > 0.3).length / w.length;
  const deep = voice(6, 90);
  assert.equal(share(await windEnvelope(deep, R, frames(deep), center)), 0);
  const gusty = add(deep, wind);
  assert.ok(share(await windEnvelope(gusty, R, frames(gusty), center)) > 0.2);
});

test("annulation : le calcul s'arrête", async () => {
  const c = new AbortController();
  c.abort();
  await assert.rejects(denoise([white(3 * R, 0.01)], R, { strength: "normal", signal: c.signal }), { name: "AbortError" });
});

// ---------- Règles du clip ----------

const report = (patch: Partial<DenoiseReport> = {}): DenoiseReport => ({
  noise: -45,
  speech: -24,
  snr: 21,
  kinds: ["steady"],
  reduction: 10,
  speechChange: -0.3,
  clicks: 0,
  windShare: 0,
  ...patch,
});

test("diagnostic à jour seulement pour les mêmes bornes, la même intensité et le même moteur", () => {
  const voiceOn: ClipVoice = { enabled: true, measure: { engine: VOICE_ENGINE, range: [10, 40], strength: "normal", report: report() } };
  assert.ok(voiceMeasureCurrent({ start: 10, end: 40, voice: voiceOn }));
  assert.ok(!needsVoiceMeasure({ start: 10, end: 40, voice: voiceOn }));
  assert.ok(activeVoice({ start: 10, end: 40, voice: voiceOn }));
  assert.ok(needsVoiceMeasure({ start: 10, end: 41, voice: voiceOn }));
  assert.ok(needsVoiceMeasure({ start: 10, end: 40, voice: { ...voiceOn, strength: "light" } }));
  assert.ok(needsVoiceMeasure({ start: 10, end: 40, voice: { ...voiceOn, measure: { ...voiceOn.measure!, engine: VOICE_ENGINE - 1 } } }));
  // Désactivé : rien à faire, rien d'appliqué.
  assert.ok(!needsVoiceMeasure({ start: 10, end: 40, voice: { ...voiceOn, enabled: false } }));
  assert.equal(activeVoice({ start: 10, end: 40, voice: { ...voiceOn, enabled: false } }), null);
  assert.equal(activeVoice({ start: 10, end: 40 }), null);
});

test("volume harmonisé : réglé sur le son débruité (bruit plus bas → le gain peut monter)", () => {
  const measure: LevelMeasure = { engine: 1, range: [0, 30], lufs: -30, basis: "speech", noise: -46, peak95: -16, peakMax: -12, lra: 4, ride: [] };
  const before = planGain(measure);
  assert.equal(before.limitedBy, "noise");
  const after = levelAfterVoice(measure, report({ reduction: 10, speechChange: -0.3 }));
  assert.equal(after.noise, -56);
  assert.equal(after.lufs, -30.3);
  assert.equal(after.peak95, measure.peak95);
  assert.ok(planGain(after).gain > before.gain + 3, `${planGain(after).gain} > ${before.gain}`);
  // Même calcul pour l'aperçu et le panneau.
  const clip = {
    start: 0,
    end: 30,
    level: { enabled: true, measure },
    voice: { enabled: true, measure: { engine: VOICE_ENGINE, range: [0, 30] as [number, number], strength: "normal" as const, report: report() } },
  };
  assert.equal(effectiveLevel(clip)!.plan.gain, planGain(after).gain);
  assert.equal(effectiveLevel({ ...clip, voice: { ...clip.voice, enabled: false } })!.plan.gain, before.gain);
});

test("appréciation du son", () => {
  assert.equal(voiceVerdict(report({ snr: null, speech: null })), "no-speech");
  assert.equal(voiceVerdict(report({ snr: 40, kinds: ["steady"] })), "clean");
  assert.equal(voiceVerdict(report({ snr: 40, kinds: ["wind"] })), "light");
  assert.equal(voiceVerdict(report({ snr: 15 })), "noisy");
  assert.equal(voiceVerdict(report({ snr: 6 })), "very-noisy");
});

test("export : chaque morceau est REMPLACÉ par le son traité (jamais traité deux fois), au sample près", () => {
  const rate = 1000;
  const processed = [Float32Array.from({ length: 3000 }, (_, i) => i), Float32Array.from({ length: 3000 }, (_, i) => -i)];
  const voiceAudio: VoiceAudio = { rate, start: 9, original: processed, processed, report: report(), strength: "normal" };
  const chunk = [new Float32Array(100).fill(7), new Float32Array(100).fill(7)];
  fillProcessed(voiceAudio, chunk, 10.5);
  assert.equal(chunk[0][0], 1500);
  assert.equal(chunk[1][99], -1599);
  const again = chunk.map((p) => p.slice());
  fillProcessed(voiceAudio, again, 10.5);
  assert.deepEqual(again, chunk);
  // Hors du son traité : laissé tel quel.
  const outside = [new Float32Array(10).fill(7), new Float32Array(10).fill(7)];
  fillProcessed(voiceAudio, outside, 8.995);
  assert.equal(outside[0][0], 7);
  assert.equal(outside[0][5], 0);
});
