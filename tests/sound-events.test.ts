/**
 * Événements sonores : familles, événements sans doublon ni faux positif évident, lecture avec la
 * transcription, poids dans la sélection (parole et son seul), collecte du son pour le classeur.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import {
  analyzeSounds,
  describeSounds,
  familyOf,
  soundSignal,
  SoundTrackBuilder,
  YAMNET_STEP,
  type LabelFamily,
  type SoundTrack,
} from "../src/lib/audio/sound-events";
import { soundMoments } from "../src/lib/ai/sound-moments";
import { describeMeasures, interestScore, measure, sentenceEnds } from "../src/lib/ai/editorial";
import { buildEditorialMoments, candidatePayload, joinSignals } from "../src/lib/ai/moments";
import { isSoundMeasure, storedMeasure } from "../src/lib/ai/display";
import { setUiLanguage } from "../src/i18n";
import type { TranscriptWord } from "../src/lib/ai/transcript";

const STEP = YAMNET_STEP;

/** Piste de `seconds` secondes ; `marks` : [famille, début (s), fin (s), note 0–100]. */
function track(seconds: number, marks: [LabelFamily, number, number, number][] = [], other: [string, number, number][] = []): SoundTrack {
  const n = Math.ceil(seconds / STEP);
  const families: Partial<Record<LabelFamily, number[]>> = {};
  for (const [f, a, b, v] of marks) {
    const arr = (families[f] ??= new Array(n).fill(0));
    const from = Math.round(a / STEP);
    for (let i = from; i < Math.min(n, Math.max(from + 1, Math.round(b / STEP))); i++) arr[i] = v;
  }
  const labels: string[] = [];
  const o = new Array(n).fill(-1);
  const os = new Array(n).fill(0);
  for (const [label, at, v] of other) {
    let k = labels.indexOf(label);
    if (k < 0) k = labels.push(label) - 1;
    const i = Math.floor(at / STEP);
    o[i] = k;
    os[i] = v;
  }
  return { version: 1, model: "yamnet", step: STEP, families, other: o, otherScore: os, labels };
}

/** Mots réguliers (1 par seconde) entre `from` et `to`, phrases de 5 mots. */
function words(from: number, to: number): TranscriptWord[] {
  const w: TranscriptWord[] = [];
  for (let t = from, k = 0; t < to; t += 1, k++) w.push({ text: (k + 1) % 5 === 0 ? "fin." : "mot", start: t, end: t + 0.6 });
  return w;
}

const loudness = (seconds: number, loud: [number, number][] = []) => {
  const db: number[] = [];
  for (let t = 0; t < seconds; t += 0.5) db.push(loud.some(([a, b]) => t >= a && t < b) ? -12 : -30);
  return { step: 0.5, db };
};

test("catégories du modèle → familles (bruit de jeu avant musique, catégories inconnues écartées)", () => {
  assert.equal(familyOf("Laughter"), "laughter");
  assert.equal(familyOf("Belly laugh"), "laughter");
  assert.equal(familyOf("Applause"), "applause");
  assert.equal(familyOf("Cheering"), "cheering");
  assert.equal(familyOf("Screaming"), "scream");
  assert.equal(familyOf("Video game music"), "game");
  assert.equal(familyOf("Gunshot, gunfire"), "game");
  assert.equal(familyOf("Music"), "music");
  assert.equal(familyOf("Crowd"), "crowd");
  assert.equal(familyOf("Speech"), "speech");
  assert.equal(familyOf("Gasp"), "surprise");
  assert.equal(familyOf("Dog"), null);
});

test("assemblage des trames : notes par famille, catégorie rare gardée à part, bruits généraux ignorés", () => {
  const b = new SoundTrackBuilder();
  const names = { 0: "Speech", 13: "Laughter", 15: "Giggle", 500: "Inside, small room", 74: "Glass" };
  b.add([{ t: STEP, cats: [[13, 0.4], [15, 0.2], [0, 0.6], [500, 0.9]] }], names);
  b.add([{ t: 0, cats: [[74, 0.5]] }], names);
  const s = b.build();
  assert.equal(s.other.length, 2);
  assert.equal(s.families.laughter?.[1], 50, "rire + gloussement : la plus forte et la moitié des autres");
  assert.equal(s.families.speech?.[1], 60);
  assert.equal(s.labels[s.other[0]], "Glass");
  assert.equal(s.other[1], -1, "« Inside, small room » n'est pas un son inhabituel");
});

test("faux positifs : une trame faible isolée n'est pas un événement ; une trame nette, si", () => {
  const weak = analyzeSounds(track(60, [["laughter", 20, 21, 32]]));
  assert.equal(weak.events.length, 0);
  const strong = analyzeSounds(track(60, [["laughter", 20, 21, 55]]));
  assert.equal(strong.events.length, 1);
  assert.equal(strong.events[0].family, "laughter");
  const applause1 = analyzeSounds(track(60, [["applause", 20, 21, 45]]));
  assert.equal(applause1.events.length, 0, "applaudissements : une seule trame moyenne ne suffit pas");
});

test("un même son n'est compté qu'une fois : trames fusionnées, familles superposées regroupées", () => {
  // Rire sur 3 trames avec un creux d'une trame : un seul événement.
  const t = track(60, [["laughter", 10, 12, 50], ["laughter", 12, 13, 5], ["laughter", 13, 15, 50]]);
  assert.equal(analyzeSounds(t).events.length, 1);
  // Acclamations et applaudissements en même temps : un seul événement (acclamations, avec applaudissements).
  const both = analyzeSounds(track(120, [["cheering", 30, 36, 60], ["applause", 31, 37, 70]]));
  assert.equal(both.events.length, 1);
  assert.equal(both.events[0].family, "cheering");
  assert.deepEqual(both.events[0].with, ["applause"]);
});

test("sons omniprésents (bruits de jeu continus, fond musical) : ambiance, jamais un moment fort", () => {
  const t = track(600, [["game", 0, 400, 60], ["music", 0, 590, 70]]);
  const a = analyzeSounds(t);
  assert.equal(a.musicBed, true);
  assert.ok(a.events.filter((e) => e.family === "game").every((e) => e.ambient));
  const s = soundSignal(t, words(0, 600), 100, 130)!;
  assert.equal(s.interest, 0);
  assert.equal(s.musicShare, 0, "fond musical permanent : non signalé");
});

test("lecture avec la transcription : rire suivi d'une réaction > rire seul ; bruit de jeu isolé = 0", () => {
  const w = [...words(0, 40), ...words(44, 80)];
  const t = track(300, [["laughter", 40, 43, 60], ["laughter", 200, 203, 60]]);
  const withReaction = soundSignal(t, w, 30, 60)!;
  const alone = soundSignal(t, w, 190, 220)!; // aucun mot après 80 s
  assert.equal(withReaction.cues[0].reaction, true);
  assert.equal(alone.cues[0].reaction, false);
  assert.ok(withReaction.interest > alone.interest, `${withReaction.interest} > ${alone.interest}`);
  assert.ok(withReaction.bonus <= 6);

  const game = track(300, [["game", 100, 101, 70], ["game", 200, 201, 70], ["scream", 202, 204, 60]]);
  const isolated = soundSignal(game, [], 90, 120)!;
  assert.equal(isolated.interest, 0, "bruit de jeu isolé : rien");
  assert.deepEqual(describeSounds(isolated), [], "et rien d'affiché");
  const reacted = soundSignal(game, [], 190, 220)!;
  assert.ok(reacted.interest > 0, "bruit de jeu suivi d'un cri : une réaction");
  assert.ok(describeSounds(reacted).some((l) => l.startsWith("bruits de jeu suivis d'une réaction")), describeSounds(reacted).join(" | "));
});

test("un événement appartient à un seul passage voisin (pas compté deux fois)", () => {
  const t = track(120, [["applause", 49, 52, 80]]);
  const w = words(0, 120);
  const a = soundSignal(t, w, 20, 50)!.cues.length;
  const b = soundSignal(t, w, 50, 80)!.cues.length;
  assert.equal(a + b, 1);
});

test("sons inhabituels : catégorie rare retenue, catégorie fréquente ignorée", () => {
  const frequent: [string, number, number][] = Array.from({ length: 40 }, (_, k) => ["Dog", 10 + k * 5, 60]);
  const t = track(300, [], [["Glass", 250, 70], ...frequent]);
  const a = analyzeSounds(t);
  const unusual = a.events.filter((e) => e.family === "unusual");
  assert.equal(unusual.length, 1);
  assert.equal(unusual[0].label, "Glass");
});

test("surprise au volume : hausse brutale hors parole et hors musique, une seule fois", () => {
  const l = loudness(120, [[60, 61]]);
  const quiet = analyzeSounds(track(120, [["crowd", 0, 1, 0]]), l);
  assert.equal(quiet.events.filter((e) => e.family === "surprise").length, 1);
  const talking = analyzeSounds(track(120, [["speech", 0, 120, 80]]), l);
  assert.equal(talking.events.filter((e) => e.family === "surprise").length, 0, "reprise de parole : pas une surprise");
  // Son qui démarre après un silence (début d'enregistrement) : pas une surprise.
  const db = loudness(120, [[60, 61]]).db.map((v, k) => (k < 100 ? -100 : v));
  const onset = analyzeSounds(track(120, [["crowd", 0, 1, 0]]), { step: 0.5, db: db.map((v, k) => (k >= 100 && k < 102 ? -12 : v)) });
  assert.equal(onset.events.filter((e) => e.family === "surprise" && e.start < 52).length, 0);
});

test("sélection au son : sans piste sonore, résultat identique ; avec acclamations, le moment est trouvé", () => {
  const length = { min: 15, max: 45 };
  const l = loudness(600, [[100, 110], [400, 420]]);
  assert.deepEqual(soundMoments(l, 600, length, 3, undefined), soundMoments(l, 600, length, 3));
  // Son uniforme (aucun pic de volume) : rien avant ; des acclamations reconnues à 300 s suffisent.
  const flat = loudness(600);
  assert.deepEqual(soundMoments(flat, 600, length, 3), []);
  const m = soundMoments(flat, 600, length, 3, track(600, [["cheering", 300, 306, 70]]));
  assert.equal(m.length, 1);
  assert.ok(m[0].start <= 300 && m[0].end >= 306, `${m[0].start}-${m[0].end}`);
  assert.equal(m[0].soundEvent, "cheering");
  assert.match(m[0].title, /^Acclamations vers 5:0\d$/);
  // Bruits de jeu seuls : pas un moment fort.
  assert.deepEqual(soundMoments(flat, 600, length, 3, track(600, [["game", 200, 202, 80]])), []);
});

test("moteur éditorial : signaux sonores dans les mesures, les indices pour l'IA et la note (6 points au plus)", () => {
  const w = words(0, 120);
  const ends = sentenceEnds(w);
  const t = track(120, [["laughter", 40, 43, 70], ["cheering", 50, 53, 70]]);
  const without = measure(w, ends, 30, 60);
  const withSounds = measure(w, ends, 30, 60, undefined, t)!;
  assert.ok(without && !("sounds" in without), "sans piste : mesures inchangées");
  assert.ok(interestScore(withSounds) > interestScore(without!));
  const lines = describeMeasures(withSounds);
  assert.ok(lines.some((l) => l.startsWith("acclamations")), lines.join(" | "));
  assert.ok(lines.some((l) => l.startsWith("rires suivis d'une réaction")), lines.join(" | "));

  // Indices envoyés au serveur : jamais plus de 300 caractères (sinon la demande serait refusée).
  assert.ok(candidatePayload(w, { min: 15, max: 45 }, 3, undefined, t).every((c) => c.signals.length <= 300));
  assert.equal(joinSignals(["a".repeat(200), "b".repeat(90), "c".repeat(20)]), `${"a".repeat(200)} · ${"b".repeat(90)}`);

  const raw = [{ start: 30, end: 60, title: "T", scores: { formatFit: 6, audience: 6, hook: 6, narrative: 6, originality: 6, trends: 5 }, confidence: "high" }];
  const ctx = { words: w, duration: 120, length: { min: 15, max: 45 }, count: 3 };
  const [plain] = buildEditorialMoments(raw, ctx);
  const [boosted] = buildEditorialMoments(raw, { ...ctx, sounds: t });
  assert.ok(boosted.editorial?.soundBonus && boosted.editorial.soundBonus <= 6);
  assert.equal(boosted.score, plain.score + boosted.editorial!.soundBonus!);
  assert.equal(plain.editorial?.soundBonus, undefined);
  assert.deepEqual(plain.editorial?.scores, boosted.editorial?.scores, "la grille reste inchangée");
});

test("affichage : sons reconnus traduits en anglais", () => {
  assert.ok(isSoundMeasure("rires suivis d'une réaction"));
  assert.ok(isSoundMeasure("musique 60 %"));
  assert.ok(!isSoundMeasure("début net"));
  setUiLanguage("en");
  try {
    assert.equal(storedMeasure("rires suivis d'une réaction"), "laughter followed by a reaction");
    assert.equal(storedMeasure("acclamations suivies d'une réaction"), "cheering followed by a reaction");
    assert.equal(storedMeasure("surprise sonore dès le début"), "sound surprise right at the start");
    assert.equal(storedMeasure("son inhabituel (Glass)"), "unusual sound (Glass)");
    assert.equal(storedMeasure("musique 60 %"), "music 60%");
  } finally {
    setUiLanguage("fr");
  }
});

test("collecte du son : ramené à 16 kHz, chevauchement des tranches classé une seule fois, instants justes", async () => {
  const posted: { start: number; length: number }[] = [];
  class FakeWorker {
    onmessage: ((e: { data: unknown }) => void) | null = null;
    onerror: unknown = null;
    postMessage(msg: { type: string; id?: number; start?: number; samples?: Float32Array }) {
      setTimeout(() => {
        if (msg.type === "init") this.onmessage?.({ data: { type: "ready", ms: 5 } });
        if (msg.type === "classify") {
          posted.push({ start: msg.start!, length: msg.samples!.length });
          const frames = Array.from({ length: msg.samples!.length / 15600 }, (_, k) => ({ t: msg.start! + k * STEP, cats: [[13, 0.6]] }));
          this.onmessage?.({ data: { type: "frames", id: msg.id, start: msg.start, frames, names: { 13: "Laughter" }, ms: 2 } });
        }
      }, 1);
    }
    terminate() {}
  }
  (globalThis as { Worker?: unknown }).Worker = FakeWorker;
  try {
    const { SoundCollector } = await import("../src/lib/audio/sound-classifier");
    const c = new SoundCollector();
    // Deux tranches de 20 s à 48 kHz qui se chevauchent de 2 s (comme l'extraction : 0–22 s puis 20–40 s).
    const rate = 48000;
    const feed = (from: number, to: number) => {
      for (let t = from; t < to; t += 1024 / rate) c.add(t, new Float32Array(1024).fill(0.1), rate);
    };
    feed(0, 22);
    feed(20, 40);
    const s = await c.finish();
    assert.ok(s);
    const total = posted.reduce((n, p) => n + p.length, 0) / 16000;
    assert.ok(total >= 40 && total < 41, `secondes classées : ${total}`);
    assert.equal(s!.other.length, Math.round(total / STEP));
    assert.ok(posted.every((p, i) => i === 0 || Math.abs(p.start - (posted[i - 1].start + posted[i - 1].length / 16000)) < 1e-6), "blocs contigus");
    assert.equal(s!.families.laughter?.[0], 60);
    assert.ok(s!.stats && s.stats.audioSeconds >= 40 && s.stats.skippedSeconds === 0);
  } finally {
    delete (globalThis as { Worker?: unknown }).Worker;
  }
});

test("explosion de jeu reconnue : reste un bruit de jeu (aucune « surprise » ajoutée au volume)", () => {
  const l = loudness(120, [[60, 61]]);
  const a = analyzeSounds(track(120, [["game", 60, 61, 80]]), l);
  assert.deepEqual(a.events.map((e) => e.family), ["game"]);
  assert.equal(soundSignal(track(120, [["game", 60, 61, 80]]), [], 50, 80, l)!.interest, 0);
});

test("sélection au son : une explosion de jeu isolée compte moins qu'un pic de même volume, la surprise au volume ne compte pas deux fois", () => {
  const length = { min: 15, max: 45 };
  const l = loudness(600, [[100, 102], [400, 402]]);
  const game = track(600, [["game", 100, 102, 80]]);
  const m = soundMoments(l, 600, length, 1, game);
  assert.ok(m[0].start <= 400 && m[0].end >= 402, "le pic sans bruit de jeu passe devant");
  // Surprise repérée au volume seul : même sélection qu'avant (le volume est déjà compté).
  const plain = track(600, [["crowd", 0, 1, 0]]);
  assert.deepEqual(
    soundMoments(l, 600, length, 3, plain).map((x) => [x.start, x.end, x.score]),
    soundMoments(l, 600, length, 3).map((x) => [x.start, x.end, x.score]),
  );
});
