import assert from "node:assert/strict";
import { test } from "node:test";
import { preselect, finalScore, type CriterionId } from "../src/lib/ai/editorial";
import { explainMoment } from "../src/lib/ai/explain";
import { momentCount, type Moment } from "../src/lib/ai/moments";
import { soundMoments } from "../src/lib/ai/sound-moments";
import type { TranscriptWord } from "../src/lib/ai/transcript";

function speak(sentences: string[], start = 0, pause = 0.8): TranscriptWord[] {
  const out: TranscriptWord[] = [];
  let t = start;
  for (const s of sentences) {
    for (const w of s.split(" ")) {
      out.push({ text: w, start: t, end: t + 0.3 });
      t += 0.36;
    }
    t += pause;
  }
  return out;
}

const STRONG = [
  "Pourquoi personne ne parle de ça ?",
  "En 2023 on a perdu 40 % de nos clients en trois mois.",
  "Et vous savez ce qui nous a sauvés ?",
  "Une seule décision, prise en dix minutes.",
];
const PLAIN = [
  "On continue avec la suite du programme de la journée.",
  "Ensuite on regarde les réglages de la caméra ensemble.",
  "Voilà la lumière est un peu plus douce maintenant.",
  "On passe au point suivant de la liste tranquillement.",
];

/** Vidéo de 30 min : passages très « mesurables » au début seulement, contenu ordinaire ensuite. */
function longVideo(): TranscriptWord[] {
  const words: TranscriptWord[] = [];
  let t = 0;
  while (t < 1800) {
    const part = t < 180 ? STRONG : PLAIN;
    const chunk = speak(part, t);
    words.push(...chunk);
    t = chunk[chunk.length - 1].end + 0.8;
  }
  return words;
}

test("nombre de moments demandé : selon la durée, et jamais plus que la vidéo n'en contient", () => {
  assert.equal(momentCount(221), 3);
  assert.equal(momentCount(1500), 10, "25 min → 10 (et non 1)");
  assert.equal(momentCount(3600), 10);
  assert.equal(momentCount(60, { min: 30, max: 60 }), 2, "1 min de clips de 30 s : 2 au plus");
  assert.equal(momentCount(20, { min: 10, max: 20 }), 2);
});

test("vidéo longue : les candidats couvrent toute la vidéo, pas seulement le début", () => {
  const words = longVideo();
  const cands = preselect(words, { min: 30, max: 60 }, 8);
  assert.equal(cands.length, 8);
  const zones = new Set(cands.map((c) => Math.floor(c.start / 300)));
  assert.ok(zones.size >= 6, `parties couvertes : ${[...zones].sort((a, b) => a - b).join(", ")}`);
  assert.ok(cands.some((c) => c.start > 1500), "la dernière partie est représentée");
  assert.ok(cands[0].start < 180, "le passage le plus fort reste en tête");
});

const sub = (v: Partial<Record<CriterionId, number>>): Record<CriterionId, number> => ({
  formatFit: 5, audience: 5, hook: 5, narrative: 5, originality: 5, av: 7, trends: 2, ...v,
});
function editorialMoment(start: number, scores: Record<CriterionId, number>, extra: Partial<Moment> = {}): Moment {
  const penalties = extra.editorial?.penalties ?? [];
  return {
    start,
    end: start + 40,
    title: "Passage",
    reason: "",
    hook: "",
    score: finalScore(scores, penalties),
    ...extra,
    editorial: {
      formats: [{ id: "storytelling", fit: 8 }],
      hybrid: false,
      audience: { interests: [], prerequisites: "", motivation: "", connivance: "" },
      scores,
      penalties,
      confidence: "moyenne",
      measured: ["débit 2,8 mots/s"],
      progression: "",
      cuts: [],
      hookRejected: false,
      preselected: false,
      ...extra.editorial,
    },
  };
}

test("« Pourquoi cette note ? » : la grille, les points forts et faibles propres à chaque passage", () => {
  const a = editorialMoment(10, sub({ hook: 9, narrative: 8, originality: 3 }), { hook: "Pourquoi personne ne parle de ça" });
  const b = editorialMoment(400, sub({ audience: 9, hook: 3 }), {
    editorial: { penalties: [{ label: "Commence en pleine phrase", points: 8, source: "mesure" }], hookRejected: true } as Moment["editorial"],
  });
  const xa = explainMoment(a);
  const xb = explainMoment(b);
  assert.equal(xa.basis, "editorial");
  assert.equal(xa.rows.length, 7, "tous les critères de la grille");
  assert.ok(xa.summary.startsWith(`Grille sur 100 : ${a.score} points`) && xa.summary.includes(`= ${a.score}.`), xa.summary);
  assert.ok(Math.abs(xa.rows.reduce((s, r) => s + r.points, 0) - a.score) <= 3, "lignes arrondies cohérentes avec la note");
  assert.ok(xb.summary.includes("moins 8 de pénalités") && xb.summary.includes(`= ${b.score}.`), xb.summary);
  assert.ok(xa.strengths.some((s) => s.startsWith("Force de l'accroche : 9/10")));
  assert.ok(xa.strengths.some((s) => s.includes("Pourquoi personne ne parle de ça")));
  assert.ok(xa.weaknesses.some((s) => s.startsWith("Originalité : 3/10")));
  assert.ok(xb.strengths.some((s) => s.startsWith("Identification du public : 9/10")));
  assert.ok(xb.weaknesses.some((s) => s.startsWith("Commence en pleine phrase (−8")));
  assert.ok(xb.weaknesses.some((s) => s.includes("Accroche proposée écartée")));
  assert.notDeepEqual(xa.strengths, xb.strengths, "explications propres à chaque passage");
});

test("« Pourquoi cette note ? » : aussi pour une analyse ancienne (mesures recalculées)", () => {
  const words = speak(STRONG, 0);
  const old: Moment = { start: 0, end: words[words.length - 1].end + 0.2, score: 82, title: "Ancien", reason: "Bon passage", hook: "" };
  const x = explainMoment(old, { words });
  assert.equal(x.basis, "legacy");
  assert.ok(x.measured.length > 0, "mesures du passage");
  assert.ok(x.strengths.some((s) => s.includes("question")), x.strengths.join(" | "));
  assert.ok(x.strengths.some((s) => s.includes("chiffre")));
  assert.ok(x.summary.includes("Relancez"));
});

test("« Pourquoi cette note ? » : aussi pour un passage choisi au son", () => {
  const db: number[] = [];
  for (let t = 0; t < 300; t += 0.5) db.push(t >= 100 && t < 108 ? -12 : -30);
  const loudness = { step: 0.5, db };
  const [m] = soundMoments(loudness, 300, { min: 30, max: 60 }, 1);
  const x = explainMoment(m, { loudness });
  assert.equal(x.basis, "sound");
  assert.ok(x.measured.some((s) => s.startsWith("pic à +18 dB")), x.measured.join(" | "));
  assert.ok(x.strengths.some((s) => s.includes("premières secondes")));
  assert.ok(x.weaknesses.some((s) => s.includes("Aucune parole")));
});
