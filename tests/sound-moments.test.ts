import assert from "node:assert/strict";
import { test } from "node:test";
import { fitLength, soundMoments } from "../src/lib/ai/sound-moments";
import { dropHallucinatedWords, hasSpeech } from "../src/lib/ai/transcript";

/** Volume : -30 dB partout, plus fort (-12 dB) pendant les passages donnés. */
function loudness(duration: number, loud: [number, number][] = [], silent = false) {
  const db: number[] = [];
  for (let t = 0; t < duration; t += 0.5) db.push(silent ? -100 : loud.some(([a, b]) => t >= a && t < b) ? -12 : -30);
  return { step: 0.5, db };
}
const words = (texts: string[]) => texts.map((text, i) => ({ text, start: i, end: i + 0.5 }));

test("vidéo plus courte que la durée demandée : clips adaptés à la vidéo", () => {
  assert.deepEqual(fitLength({ min: 30, max: 60 }, 600), { min: 30, max: 60 }, "vidéo longue : inchangé");
  assert.deepEqual(fitLength({ min: 30, max: 60 }, 45), { min: 30, max: 60 }, "assez longue pour un clip");
  const short = fitLength({ min: 30, max: 60 }, 20);
  assert.ok(short.max <= 20 && short.min >= 5 && short.min <= short.max, JSON.stringify(short));
  const tiny = fitLength({ min: 15, max: 30 }, 3);
  assert.ok(tiny.max <= 3 && tiny.min <= tiny.max, JSON.stringify(tiny));
});

test("sans parole : les passages les plus intenses au son, sans chevauchement", () => {
  const m = soundMoments(loudness(600, [[100, 110], [400, 420], [250, 252]]), 600, { min: 30, max: 60 }, 3);
  assert.equal(m.length, 3);
  // Le passage le plus long et fort d'abord, chaque pic dans son clip.
  assert.ok(m[0].start <= 400 && m[0].end >= 420, `${m[0].start}-${m[0].end}`);
  assert.ok(m.some((x) => x.start <= 100 && x.end >= 110));
  assert.ok(m.some((x) => x.start <= 250 && x.end >= 252));
  for (const a of m) {
    assert.ok(a.end - a.start >= 30 && a.end - a.start <= 60);
    assert.equal(a.hook, "", "pas d'accroche inventée");
    for (const b of m) if (a !== b) assert.ok(a.end <= b.start || b.end <= a.start, "pas de chevauchement");
  }
  assert.ok(m[0].score >= m[1].score && m[1].score >= m[2].score);
});

test("sans parole, vidéo courte : la vidéo entière en un clip, même presque silencieuse", () => {
  for (const l of [loudness(20), loudness(20, [], true), undefined]) {
    const m = soundMoments(l, 20, fitLength({ min: 30, max: 60 }, 20), 3);
    assert.equal(m.length, 1);
    assert.equal(m[0].start, 0);
    assert.equal(m[0].end, 20);
  }
});

test("vidéo silencieuse, son uniforme ou volume non mesuré : aucun passage inventé", () => {
  assert.deepEqual(soundMoments(loudness(600, [], true), 600, { min: 30, max: 60 }, 3), []);
  assert.deepEqual(soundMoments(loudness(600), 600, { min: 30, max: 60 }, 3), []);
  assert.deepEqual(soundMoments(undefined, 600, { min: 30, max: 60 }, 3), []);
});

test("transcriptions enregistrées : « Thank you » en boucle retiré, vraie parole gardée", () => {
  const fake = words(Array.from({ length: 243 }, (_, i) => (i % 2 ? "you." : "Thank")));
  assert.deepEqual(dropHallucinatedWords(fake), []);
  assert.equal(hasSpeech(dropHallucinatedWords(fake)), false, "vidéo sans parole");
  const real = words("Merci à tous d'être là, aujourd'hui on teste le nouveau Discord qui consomme dix fois moins".split(" "));
  assert.equal(dropHallucinatedWords(real), real, "vraie parole intacte (même avec « Merci »)");
  assert.equal(hasSpeech(real), true);
  // Quelques mots épars sur une longue vidéo (jeu sans commentaire) : sélection au son.
  assert.equal(hasSpeech(real, 600), false, "15 mots en 10 min");
  assert.equal(hasSpeech(real, 120), true, "15 mots en 2 min");
});

test("sans parole : le moment fort arrive au début du clip, avec un peu d'élan", () => {
  const m = soundMoments(loudness(300, [[100, 108]]), 300, { min: 30, max: 60 }, 1);
  assert.equal(m.length, 1);
  assert.ok(m[0].start < 100 && 100 - m[0].start <= 8, `début ${m[0].start} : le pic (100 s) arrive dans les premières secondes`);
});
