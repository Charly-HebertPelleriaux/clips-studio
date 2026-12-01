import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adjustConfidence,
  audioQuality,
  CRITERIA,
  distinctMoments,
  finalScore,
  measure,
  measuredPenalties,
  preselect,
  sentenceEnds,
  tidyBounds,
  verifyQuote,
} from "../src/lib/ai/editorial";
import { buildEditorialMoments, candidatePayload, parseInsight } from "../src/lib/ai/moments";
import { LoudnessMeter, loudnessStats } from "../src/lib/video/loudness";
import { padStart } from "../src/lib/ai/sentences";
import type { TranscriptWord } from "../src/lib/ai/transcript";

/** Transcription simulée : ~2,8 mots/s, pause de 0,8 s entre les phrases. */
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

// Quatre catégories de vidéos, en français et en anglais.
const STORY = [
  "Il y a trois ans j'ai tout quitté pour ouvrir une boulangerie.",
  "Le premier jour personne n'est venu.",
  "Pas un seul client de toute la journée.",
  "Le soir j'ai pleuré dans la réserve.",
  "Et puis une vieille dame est entrée à dix-neuf heures.",
  "Elle a goûté un croissant et elle m'a dit une phrase que je n'oublierai jamais.",
  "Vous allez réussir parce que vous faites ça avec le cœur.",
  "Aujourd'hui on a quatre boutiques et elle vient toujours le mardi.",
];
const DEBATE = [
  "Donc comme je disais tout à l'heure.",
  "Je ne suis pas du tout d'accord avec toi.",
  "Le télétravail ne tue pas la productivité, c'est faux.",
  "Les chiffres montrent 13 % de productivité en plus chez les télétravailleurs.",
  "Pourquoi les entreprises refusent alors ?",
  "Parce que les managers ont peur de perdre le contrôle.",
  "C'est une question de confiance, pas de rendement.",
];
const LECTURE = [
  "Euh alors euh on va voir euh la photosynthèse.",
  "La plante capte la lumière.",
  "Elle transforme le dioxyde de carbone en sucre.",
  "Elle rejette de l'oxygène.",
  "Voilà c'est tout pour aujourd'hui.",
];
const PODCAST_EN = [
  "So anyway that's what we talked about last week.",
  "Here is the thing nobody tells you about saving money.",
  "Most people save what is left after spending.",
  "Rich people spend what is left after saving.",
  "Why does that tiny change matter so much?",
  "Because it turns saving into a habit instead of a decision.",
];

test("phrases : ponctuation finale ou longue pause", () => {
  const words = [
    { text: "Bonjour", start: 0, end: 0.4 },
    { text: "à", start: 0.45, end: 0.5 },
    { text: "tous.", start: 0.55, end: 0.9 },
    { text: "Aujourd'hui", start: 1.0, end: 1.4 },
    { text: "on", start: 2.5, end: 2.6 }, // pause de 1,1 s avant
    { text: "commence", start: 2.65, end: 3 },
  ];
  assert.deepEqual(sentenceEnds(words), [false, false, true, true, false, true]);
});

test("mesures : débit, silences, hésitations, questions, chiffres, début et fin", () => {
  const words = speak(DEBATE);
  const ends = sentenceEnds(words);
  const m = measure(words, ends, words[0].start, words[words.length - 1].end)!;
  assert.ok(m.wordsPerSecond > 2 && m.wordsPerSecond < 3.2, `débit ${m.wordsPerSecond}`);
  assert.equal(m.questions, 1);
  assert.equal(m.numbers, 1, "« 13 »");
  assert.equal(m.contextOpener, true, "commence par « Donc »");
  assert.equal(m.cleanStart, true);
  assert.equal(m.cleanEnd, true);

  const lecture = speak(LECTURE);
  const ml = measure(lecture, sentenceEnds(lecture), 0, lecture[lecture.length - 1].end)!;
  assert.ok(ml.fillerRatio > 0.06, "« euh » repérés");
  assert.ok(audioQuality(ml) < audioQuality(m), "hésitations : qualité audio plus faible");
});

test("début ou fin en pleine phrase : pénalités mesurées", () => {
  const words = speak(STORY);
  const ends = sentenceEnds(words);
  // Du 3e mot de la 1re phrase jusqu'au milieu de la 3e.
  const m = measure(words, ends, words[2].start, words[18].end)!;
  const labels = measuredPenalties(m).map((p) => p.label);
  assert.ok(labels.includes("Commence en pleine phrase"));
  assert.ok(labels.includes("Finit en pleine phrase"));
});

test("bornes recalées sur des phrases entières", () => {
  const words = speak(STORY);
  const ends = sentenceEnds(words);
  const fixed = tidyBounds(words, ends, words[2].start, words[18].end, 90);
  const m = measure(words, ends, fixed.start, fixed.end)!;
  assert.equal(m.cleanStart, true);
  assert.equal(m.cleanEnd, true);
  assert.ok(fixed.start < words[2].start && fixed.end > words[18].end);
});

test("préclassement : passages sur des phrases entières, dans la durée, sans chevauchement", () => {
  const words = speak([...STORY, ...DEBATE, ...LECTURE, ...STORY, ...DEBATE]);
  const cands = preselect(words, { min: 10, max: 25 }, 6);
  assert.ok(cands.length >= 3, `${cands.length} candidats`);
  const ends = sentenceEnds(words);
  for (const c of cands) {
    const d = c.end - c.start;
    assert.ok(d >= 10 && d <= 25.5, `durée ${d}`);
    const m = measure(words, ends, c.start, c.end)!;
    assert.ok(m.cleanStart && m.cleanEnd, "phrases entières");
  }
  for (let i = 0; i < cands.length; i++)
    for (let j = i + 1; j < cands.length; j++) {
      const o = Math.min(cands[i].end, cands[j].end) - Math.max(cands[i].start, cands[j].start);
      assert.ok(o <= 0.3 * Math.min(cands[i].end - cands[i].start, cands[j].end - cands[j].start));
    }
  assert.deepEqual(cands.map((c) => c.id), cands.map((_, i) => `c${i + 1}`));
  // Le passage du cours plein de « euh » n'est pas en tête.
  const lectureStart = words.find((w) => w.text === "Euh")!.start;
  assert.ok(!(cands[0].start <= lectureStart && cands[0].end > lectureStart));
});

test("accroche : citation exacte acceptée (casse, accents, apostrophes), invention refusée", () => {
  const words = speak(STORY);
  const end = words[words.length - 1].end;
  assert.equal(
    verifyQuote("le premier jour, PERSONNE n’est venu", words, 0, end),
    "Le premier jour personne n’est venu",
  );
  assert.equal(
    verifyQuote("Vous allez réussir parce que vous faites ça avec le cœur", words, 0, end),
    "Vous allez réussir parce que vous faites ça avec le cœur",
  );
  assert.equal(verifyQuote("Elle a changé ma vie pour toujours", words, 0, end), null, "paroles inventées");
  assert.equal(verifyQuote("premier jour personne", words, 30, end), null, "hors du passage");
  assert.equal(verifyQuote("le premier", words, 0, end), null, "trop court");
  assert.equal(verifyQuote("remier jour personne", words, 0, end), null, "mot coupé");
});

test("note sur 100 : grille pondérée, pénalités plafonnées", () => {
  const all10 = Object.fromEntries(CRITERIA.map((c) => [c.id, 10])) as Parameters<typeof finalScore>[0];
  assert.equal(CRITERIA.reduce((s, c) => s + c.weight, 0), 100);
  assert.equal(finalScore(all10, []), 100);
  assert.equal(finalScore({ ...all10, formatFit: 6 }, []), 90, "25 × 0,6 = 15");
  assert.equal(finalScore(all10, [{ label: "x", points: 8, source: "mesure" }]), 92);
  assert.equal(finalScore(all10, Array(10).fill({ label: "x", points: 15, source: "ia" })), 60, "pénalités plafonnées à 40");
});

test("confiance de l'IA abaissée si les mesures relèvent plusieurs défauts", () => {
  assert.equal(adjustConfidence("high", []), "élevée");
  assert.equal(adjustConfidence("high", [{ label: "a", points: 8, source: "mesure" }, { label: "b", points: 5, source: "mesure" }]), "moyenne");
  assert.equal(adjustConfidence("n'importe quoi", []), "moyenne");
});

test("volume : pas de 0,5 s, pics de voix comptés une fois par montée", () => {
  const meter = new LoudnessMeter();
  const rate = 1000;
  // 10 s : voix normale (-26 dB), avec deux montées (−14 dB) à 3 s et 7 s.
  for (let s = 0; s < 10; s++) {
    const amp = s === 3 || s === 7 ? 0.2 : 0.05;
    meter.add(s, new Float32Array(rate).fill(amp), rate);
  }
  const env = meter.envelope();
  assert.equal(env.db.length, 20);
  assert.equal(env.db[0], -26);
  const stats = loudnessStats(env, 0, 10)!;
  assert.equal(stats.peaks, 2);
  assert.ok(stats.rangeDb >= 10);
  assert.equal(loudnessStats(env, 0, 1), null, "trop court pour mesurer");
  assert.equal(loudnessStats(undefined, 0, 10), null, "transcription plus ancienne : pas de mesure");
});

// ---------- Assemblage des réponses de l'IA ----------

const WORDS = speak([...STORY, ...DEBATE, ...PODCAST_EN]);
const ctx = { words: WORDS, duration: 200, length: { min: 10, max: 30 }, count: 3 };
const at = (text: string) => WORDS.find((w) => w.text === text)!;

const aiMoment = (over: Record<string, unknown> = {}) => ({
  start: at("Il").start,
  end: at("mardi.").end,
  candidate: "c1",
  title: "La boulangerie vide",
  formats: [
    { id: "storytelling", fit: 9 },
    { id: "emotion", fit: 8 },
    { id: "inventé", fit: 10 }, // format inconnu : écarté
  ],
  audience: {
    interests: ["entrepreneuriat", "reconversion"],
    prerequisites: "aucun",
    motivation: "se donner du courage",
    connivance: "tout le monde a connu un premier jour difficile",
  },
  scores: { formatFit: 9, audience: 8, hook: 8, narrative: 9, originality: 6, trends: 3, av: 0 },
  penalties: [],
  hook: "Le premier jour personne n'est venu",
  justification: "Une histoire complète avec une chute forte.",
  progression: "situation, échec, rencontre, réussite",
  cuts: [{ start: at("Pas").start, end: at("journée.").end, reason: "redit la phrase précédente" }],
  confidence: "high",
  ...over,
});

test("moment éditorial : note calculée ici, formats, public, accroche vérifiée", () => {
  const [m] = buildEditorialMoments([aiMoment()], ctx);
  const e = m.editorial!;
  assert.deepEqual(e.formats.map((f) => f.id), ["storytelling", "emotion"]);
  assert.equal(e.hybrid, true, "storytelling 9 et émotion 8 : hybride");
  assert.equal(e.scores.av, audioQuality(measure(WORDS, sentenceEnds(WORDS), m.start, m.end)!), "qualité audio mesurée, pas celle de l'IA");
  assert.equal(m.score, finalScore(e.scores, e.penalties));
  assert.equal(m.hook, "Le premier jour personne n’est venu");
  assert.equal(e.hookRejected, false);
  assert.equal(e.confidence, "élevée");
  assert.equal(e.cuts.length, 1);
  assert.equal(m.reason, "Une histoire complète avec une chute forte.");
});

test("accroche inventée par l'IA : écartée et signalée", () => {
  const [m] = buildEditorialMoments([aiMoment({ hook: "Elle a sauvé ma boulangerie et ma vie" })], ctx);
  assert.equal(m.hook, "");
  assert.equal(m.editorial!.hookRejected, true);
});

test("passage mal coupé par l'IA : recalé sur des phrases entières ; le découpage se mesure", () => {
  const [m] = buildEditorialMoments(
    [aiMoment({ start: at("premier").start, end: at("journée.").start, penalties: ["badly_cut", "missing_context"] })],
    ctx,
  );
  const e = m.editorial!;
  const ms = measure(WORDS, sentenceEnds(WORDS), m.start, m.end)!;
  assert.ok(ms.cleanStart && ms.cleanEnd, "recalé");
  assert.deepEqual(e.penalties.map((p) => p.source), ["ia"], "« badly_cut » ignoré : seule reste la pénalité de contexte");
  assert.equal(e.penalties[0].label, "Nécessite un contexte absent du clip");
});

test("propositions triées par note, sans chevauchement, en nombre limité", () => {
  const debate = aiMoment({
    start: at("Je").start,
    end: at("rendement.").end,
    formats: [{ id: "debate", fit: 9 }],
    scores: { formatFit: 9, audience: 9, hook: 9, narrative: 8, originality: 8, trends: 6 },
    hook: "Le télétravail ne tue pas la productivité",
  });
  const english = aiMoment({
    start: at("Here").start,
    end: at("decision.").end,
    formats: [{ id: "reveal", fit: 8 }, { id: "question", fit: 6 }],
    scores: { formatFit: 7, audience: 7, hook: 7, narrative: 7, originality: 5, trends: 2 },
    hook: "Here is the thing nobody tells you about saving money",
  });
  const overlapping = aiMoment({ start: at("Le").start + 1, scores: { formatFit: 2, audience: 2, hook: 2, narrative: 2, originality: 2, trends: 0 } });
  const out = buildEditorialMoments([english, overlapping, aiMoment(), debate], ctx);
  assert.equal(out.length, 3);
  assert.ok(out[0].score >= out[1].score && out[1].score >= out[2].score);
  assert.equal(out.find((m) => m.hook.startsWith("Here"))!.editorial!.hybrid, false, "8 contre 6 : pas hybride");
  assert.ok(out.every((m) => m.hook), "accroches anglaises et françaises vérifiées");
});

test("réponse de l'ancienne fonction (sans sous-notes) : acceptée, sans analyse éditoriale", () => {
  const [m] = buildEditorialMoments(
    [{ start: at("Il").start, end: at("mardi.").end, score: 70, title: "T", reason: "R", hook: "inventé de toutes pièces ici" }],
    ctx,
  );
  assert.equal(m.editorial, undefined);
  assert.equal(m.score, 70);
  assert.equal(m.hook, "", "accroche non citée : écartée aussi");
});

test("réponses mal formées : ignorées sans erreur", () => {
  assert.deepEqual(buildEditorialMoments([null, "x", { start: "a" }, { start: 0, end: 1 }], ctx), []);
  assert.equal(parseInsight(null), null);
  assert.equal(parseInsight({ topic: "" }), null);
  assert.deepEqual(parseInsight({ topic: " Reconversion ", summary: "s", references: ["a", 3, "b"], recentTopics: "x" }), {
    topic: "Reconversion",
    summary: "s",
    references: ["a", "b"],
    recentTopics: [],
  });
});

test("candidats envoyés à l'IA : instants arrondis et indices lisibles", () => {
  const payload = candidatePayload(WORDS, { min: 10, max: 30 }, 3);
  assert.ok(payload.length > 0 && payload.length <= 12);
  assert.match(payload[0].signals, /débit .* mots\/s/);
  assert.ok(payload.every((c) => Number.isInteger(c.start * 10)));
});

test("propositions de l'IA qui se chevauchent après recalage : séparées", () => {
  const story = aiMoment();
  // Le second commence 2 phrases avant la fin du premier.
  const overlapping = aiMoment({
    start: at("Aujourd'hui").start,
    end: at("rendement.").end,
    formats: [{ id: "debate", fit: 8 }],
    scores: { formatFit: 8, audience: 7, hook: 7, narrative: 7, originality: 6, trends: 3 },
    hook: "Je ne suis pas du tout d'accord avec toi",
  });
  const out = buildEditorialMoments([story, overlapping], { ...ctx, length: { min: 10, max: 40 } });
  assert.equal(out.length, 2);
  const [x, y] = [...out].sort((p, q) => p.start - q.start);
  assert.ok(x.end <= y.start, `${x.end} ≤ ${y.start}`);
});

test("passage publicitaire (sponsor, code promo) : écarté, sauf s'il répond à la consigne", () => {
  assert.equal(buildEditorialMoments([aiMoment({ penalties: ["promotional"] })], ctx).length, 0);
  const asked = buildEditorialMoments([aiMoment({ penalties: ["promotional"], focusMatch: true })], { ...ctx, focus: "le partenariat" });
  assert.equal(asked.length, 1);
  assert.ok(asked[0].editorial!.penalties.some((p) => p.label === "Passage publicitaire"));
});

test("marges de coupe : jamais dans le mot voisin (parole enchaînée)", async () => {
  const { padEnd } = await import("../src/lib/ai/sentences");
  // Mots séparés de 0,06 s : la marge fixe (0,15 s / 0,25 s) mordrait sur le mot voisin.
  const w: TranscriptWord[] = [
    { text: "a", start: 1, end: 1.3 },
    { text: "b", start: 1.36, end: 1.66 },
    { text: "c.", start: 1.72, end: 2 },
    { text: "d", start: 3, end: 3.3 },
  ];
  assert.ok(padStart(w, 1) > w[0].end, "début après la fin du mot précédent");
  assert.ok(padEnd(w, 1) < w[2].start, "fin avant le début du mot suivant");
  // Silence assez long : marges habituelles.
  assert.equal(padEnd(w, 2), 2.25);
  assert.equal(padStart(w, 3), 2.85);
  assert.equal(padStart(w, 0), 0.85);
  // tidyBounds suit la même règle : phrase qui suit une autre sans pause.
  const v: TranscriptWord[] = [
    { text: "fin.", start: 0, end: 0.4 },
    { text: "Début", start: 0.45, end: 0.8 },
    { text: "ici.", start: 0.85, end: 1.2 },
    { text: "Suite", start: 1.25, end: 1.6 },
  ];
  const b = tidyBounds(v, sentenceEnds(v), 0.45, 1.2, 60);
  assert.ok(b.start >= v[0].end && b.end <= v[3].start, "ni « fin » ni « Suite » dans le passage");
});

// ---------- Repris de ShortsFlow (MIT) : phrases, bords vides, doublons ----------

test("phrases : dans une transcription ponctuée, une respiration ne coupe pas la phrase", () => {
  // 6 phrases ponctuées ; dans la 2e, une pause de 1 s au milieu.
  const words = speak(["Un deux trois.", "Quatre cinq six sept huit.", "Neuf.", "Dix.", "Onze.", "Douze."]);
  const shift = 1;
  for (let i = 4; i < words.length; i++) {
    words[i] = { ...words[i], start: words[i].start + shift, end: words[i].end + shift };
  }
  const ends = sentenceEnds(words);
  assert.equal(ends[3], false, "« Quatre » suivi d'une respiration : la phrase continue");
  assert.equal(ends[7], true, "« huit. » termine la phrase");
  // Sans ponctuation : une pause de 0,8 s après un article ne termine pas la phrase.
  const raw = [
    { text: "je", start: 0, end: 0.2 },
    { text: "pense", start: 0.25, end: 0.5 },
    { text: "que", start: 0.55, end: 0.7 },
    { text: "le", start: 0.75, end: 0.9 },
    { text: "problème", start: 1.7, end: 2.1 },
    { text: "vient", start: 3.0, end: 3.3 },
  ];
  assert.deepEqual(sentenceEnds(raw), [false, false, false, false, true, true]);
  assert.equal(sentenceEnds([{ text: "M.", start: 0, end: 0.2 }, { text: "Dupont", start: 0.25, end: 0.6 }])[0], false, "abréviation");
});

test("bornes : phrase vide en ouverture, formule de fin et phrase abandonnée retirées", () => {
  const words = speak(["Bon alors voilà.", ...STORY.slice(0, 5), "Abonnez-vous à la chaîne."]);
  const ends = sentenceEnds(words);
  const b = tidyBounds(words, ends, 0, words[words.length - 1].end, 90, 5);
  const said = words.filter((w) => w.start >= b.start && w.end <= b.end).map((w) => w.text);
  assert.equal(said[0], "Il", "commence sur la première vraie phrase");
  assert.equal(said[said.length - 1], "heures.", "finit avant « Abonnez-vous »");
  // Le clip ne descend jamais sous `minLength`.
  const kept = tidyBounds(words, ends, 0, words[words.length - 1].end, 90, 200);
  assert.equal(kept.start, padStart(words, 0));

  const cut = speak([...STORY.slice(0, 4), "Et je me suis dit que parce que"]);
  cut[cut.length - 1] = { ...cut[cut.length - 1], text: "que…" };
  const c = tidyBounds(cut, sentenceEnds(cut), 0, cut[cut.length - 1].end, 90, 5);
  assert.ok(c.end < cut[cut.length - 8].start, "phrase abandonnée retirée");
});

test("bornes : la réponse à une question finale est prise, l'ouverture « Parce que… » prend sa question", () => {
  const words = speak(DEBATE);
  const ends = sentenceEnds(words);
  const said = (b: { start: number; end: number }) => words.filter((w) => w.start >= b.start && w.end <= b.end).map((w) => w.text);
  const first = (text: string) => words.findIndex((w) => w.text === text);
  const question = words.findIndex((w) => w.text === "?");
  // Clip qui finit sur « Pourquoi les entreprises refusent alors ? » : la réponse suit, courte.
  const asked = tidyBounds(words, ends, words[first("Le")].start, words[question].end, 90, 5, 90);
  assert.equal(said(asked).at(-1), "contrôle.", "fin sur la réponse");
  // Sans place pour la réponse (durée maximale) alors qu'elle suit aussitôt : la question ouvre
  // l'échange suivant, elle est retirée.
  const tight = tidyBounds(words, ends, words[first("Le")].start, words[question].end, 90, 5, 10);
  assert.equal(said(tight).at(-1), "télétravailleurs.");
  // Suivie d'un long silence, elle conclut : gardée.
  const after = words.map((w, i) => (i > question ? { ...w, start: w.start + 3, end: w.end + 3 } : w));
  const rhetorical = tidyBounds(after, sentenceEnds(after), after[first("Le")].start, after[question].end, 90, 5, 10);
  assert.equal(said(rhetorical).at(-1), "?");
  // Ouverture « Parce que… » : la question d'avant vient avec.
  const reply = tidyBounds(words, ends, words[first("Parce")].start, words[words.length - 1].end, 90, 5, 90);
  assert.equal(said(reply)[0], "Pourquoi", "ouverture sur la question");
  // « Donc comme je disais… » ouvre la vidéo : rien avant, rien de changé.
  const start = tidyBounds(words, ends, 0, words[first("faux.")].end, 90, 5, 90);
  assert.equal(said(start)[0], "Donc");
});

test("bornes : une annonce finale (« Je vais vous dire un truc. ») prend sa suite ou est retirée", () => {
  const long = "Personne dans le quartier ne savait que la vieille dame avait été la meilleure pâtissière de Lyon pendant quarante ans avant de prendre sa retraite.";
  const teaser = "Je vais vous dire un truc.";
  const short = speak([...STORY.slice(0, 4), teaser, "Elle était pâtissière."]);
  const s1 = tidyBounds(short, sentenceEnds(short), 0, short[short.findIndex((w) => w.text === "truc.")].end, 90, 5, 90);
  assert.equal(short.filter((w) => w.start >= s1.start && w.end <= s1.end).at(-1)?.text, "pâtissière.", "suite courte prise");
  const far = speak([...STORY.slice(0, 4), teaser, long]);
  const s2 = tidyBounds(far, sentenceEnds(far), 0, far[far.findIndex((w) => w.text === "truc.")].end, 90, 5, 90);
  assert.equal(far.filter((w) => w.start >= s2.start && w.end <= s2.end).at(-1)?.text, "réserve.", "annonce sans suite retirée");
});

test("mesures : formule d'accueil ou de fin pénalisée", () => {
  const words = speak(["Salut à tous et bienvenue dans ce nouvel épisode.", ...STORY.slice(0, 3)]);
  const m = measure(words, sentenceEnds(words), 0, words[words.length - 1].end)!;
  assert.equal(m.boilerplate, 2);
  assert.ok(measuredPenalties(m).some((p) => p.label === "Formule d'accueil ou de fin"));
  const clean = speak(STORY.slice(0, 3));
  assert.equal(measure(clean, sentenceEnds(clean), 0, clean[clean.length - 1].end)!.boilerplate, 0);
});

test("doublons : un passage qui redit la même idée est écarté, le mieux noté reste", () => {
  const idea = ["Le télétravail augmente la productivité des salariés.", "Les salariés en télétravail produisent davantage."];
  const words = speak([...idea, ...STORY.slice(0, 2), ...idea, ...DEBATE.slice(1, 3)]);
  const at = (i: number) => words[i].start;
  const n = idea.join(" ").split(" ").length;
  const s2 = n + STORY.slice(0, 2).join(" ").split(" ").length;
  const list = [
    { start: at(0), end: words[n - 1].end, score: 70 },
    { start: at(s2), end: words[s2 + n - 1].end, score: 80 },
    { start: words[n].start, end: words[s2 - 1].end, score: 60 },
  ];
  const kept = distinctMoments(list, words);
  assert.deepEqual(kept.map((m) => m.score), [80, 60]);
});
