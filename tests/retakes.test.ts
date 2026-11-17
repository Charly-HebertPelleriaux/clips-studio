/**
 * Prises ratées : repérage dans le texte (prise ratée, hésitation naturelle, répétition volontaire,
 * insistance rhétorique), vérification par le son (bords calmes, respiration gardée, pause qui
 * reste, raccord écouté), application et annulation dans le clip.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { analyzeFrames } from "../src/lib/speech/acoustics";
import { measureFrames } from "../src/lib/speech/dsp";
import { planCuts } from "../src/lib/speech/plan";
import { findRetakes, nearWord, type RetakeCandidate } from "../src/lib/speech/retakes";
import type { TextWord } from "../src/lib/speech/hesitations";
import { createClip, type Clip, type Composition, type Retake, type Tighten } from "../src/lib/edit-plan";
import {
  activeCuts,
  chooseRetake,
  displayClip,
  outputDuration,
  pendingTighten,
  retakeStates,
  TIGHTEN_ENGINE,
  videoJoinIssue,
  withUserChoices,
} from "../src/lib/tighten";
import { SR, Track, wordsFor } from "./speech-synth";

// ---------------------------------------------------------------------------------------------
// Texte
// ---------------------------------------------------------------------------------------------

/** Mots « façon transcription » : 0,35 s par mot ; `pauses[i]` = silence avant le mot i. */
function said(s: string, pauses: Record<number, number> = {}): TextWord[] {
  let t = 0;
  return s.split(" ").map((text, i) => {
    t += pauses[i] ?? 0;
    const w = { text, start: t, end: t + 0.3 };
    t += 0.35;
    return w;
  });
}

/** Répétitions trouvées : « [texte retiré] verdict ». */
function verdicts(s: string, pauses: Record<number, number> = {}): string[] {
  const words = said(s, pauses);
  return findRetakes(words).map((c: RetakeCandidate) => `[${words.slice(c.from, c.resume).map((w) => w.text).join(" ")}] ${c.verdict}`);
}

test("texte : prises ratées repérées (phrase recommencée, coupée, corrigée, annoncée, bégaiement)", () => {
  assert.deepEqual(verdicts("Bonjour, aujourd'hui nous allons... Bonjour, aujourd'hui je vais vous montrer le projet.", { 4: 0.6 }), [
    "[Bonjour, aujourd'hui nous allons...] retake",
  ]);
  assert.deepEqual(verdicts("je suis venu pour… je suis venu pour vous parler du budget.", { 4: 0.4 }), ["[je suis venu pour…] retake"]);
  assert.deepEqual(verdicts("le probème, le problème est simple."), ["[le probème,] retake"], "erreur de diction corrigée");
  assert.deepEqual(verdicts("c'est un probème… problème de budget."), ["[probème…] retake"], "mot raté au milieu d'une phrase");
  assert.deepEqual(verdicts("Nous allons, pardon, je vais vous expliquer."), ["[Nous allons, pardon,] retake"], "correction annoncée");
  assert.deepEqual(verdicts("alors on va on va voir le résultat."), ["[on va] retake"], "groupe de mots répété");
  assert.deepEqual(verdicts("c'est le le le problème de demain."), ["[le le] retake"], "petit mot répété trois fois : on garde le dernier");
  assert.deepEqual(verdicts("We are going to... we are gonna talk about the plan.", { 4: 0.5 }), ["[We are going to...] retake"]);
  // Ponctuation trompeuse : la phrase s'arrête sur un mot qui ne peut pas la finir.
  assert.deepEqual(verdicts("Bonjour, aujourd'hui nous allons. Bonjour, aujourd'hui je vais vous montrer le projet."), [
    "[Bonjour, aujourd'hui nous allons.] retake",
  ]);
});

test("texte : répétitions volontaires et insistance rhétorique jamais proposées", () => {
  const proposed = (s: string) => verdicts(s).filter((v) => v.endsWith("retake") || v.endsWith("possible"));
  for (const s of [
    "On ne lâche rien. On ne lâche rien !",
    "Nous avons travaillé dur. Nous avons gagné.",
    "C'est important. C'est vraiment important.",
    "Il y a deux choses. Il y a d'abord le prix.",
    "Le problème c'est le temps. Le problème c'est aussi l'argent.",
    "un chat, un chien, un lapin.",
    "c'est très très bien.",
    "non non non, pas du tout.",
    "vite vite, on y va.",
    "je je pense que oui.", // bégaiement d'un petit mot : traité avec les hésitations (« je je »)
    "et puis on a vu, et puis on est partis.", // récit enchaîné : discours naturel
    "Le sport, le sport c'est la vie.",
    "les grands, les grandes, tout le monde.", // énumération : même mot, accord différent
    "En 2024, 2025, 2026 les prix montent.", // des chiffres ne sont jamais une erreur de diction
    "Et franchement, franchement, je pense que oui.",
    "bougez, bougez, bougez !",
    "Je pense que c'est bien. Je pense aussi que c'est utile.",
  ]) {
    assert.deepEqual(proposed(s), [], s);
  }
  assert.deepEqual(verdicts("On ne lâche rien. On ne lâche rien !"), ["[On ne lâche rien.] rhetorical"]);
  assert.deepEqual(verdicts("un chat, un chien."), ["[un chat,] deliberate"]);
  assert.deepEqual(verdicts("c'est très très bien."), ["[très] deliberate"]);
});

test("texte : cas douteux seulement proposés (à vérifier), jamais coupés d'office", () => {
  assert.deepEqual(verdicts("Il faut, il faut absolument venir."), ["[Il faut,] possible"], "peut être une insistance");
  assert.deepEqual(verdicts("On va voir le- Le budget est bon."), ["[On va voir le-] possible"], "phrase abandonnée");
  assert.deepEqual(verdicts("Je voulais vous dire que... Voilà le plan.", { 5: 0.8 }), ["[Je voulais vous dire que...] possible"]);
  assert.ok(nearWord("probeme", "probleme") && !nearWord("chat", "chien") && !nearWord("important", "vraiment"));
});

// ---------------------------------------------------------------------------------------------
// Son
// ---------------------------------------------------------------------------------------------

/**
 * Clip de 30 s : une phrase, puis « Bonjour, aujourd'hui nous allons… » abandonné, une respiration,
 * et la reprise « Bonjour, aujourd'hui je vais vous montrer le projet. », puis la suite.
 */
function retakeScene(opts: { gap?: number; breath?: boolean } = {}) {
  const gap = opts.gap ?? 0.7;
  const t = new Track(30).background(0.002, 0.003);
  const a0 = 3.5;
  const a1 = 5.0;
  const b0 = a1 + gap;
  t.speech(0.5, 2.8).speech(a0, a1, 150);
  if (opts.breath !== false && gap >= 0.6) t.breath(a1 + 0.15, b0 - 0.12);
  t.speech(b0, b0 + 3.2, 150).speech(b0 + 3.7, 18).speech(18.6, 28);
  const words: TextWord[] = [
    ...wordsFor(0.5, 2.8, ["Salut", "tout", "le", "monde."]),
    ...wordsFor(a0, a1, ["Bonjour,", "aujourd'hui", "nous", "allons..."]),
    ...wordsFor(b0, b0 + 3.2, ["Bonjour,", "aujourd'hui", "je", "vais", "vous", "montrer", "le", "projet."]),
    ...wordsFor(b0 + 3.7, 18, "on commence par les chiffres de la semaine et ensuite les idées pour la suite.".split(" ")),
    ...wordsFor(18.6, 28, "voilà pour aujourd'hui merci à tous et à bientôt pour la prochaine vidéo ensemble.".split(" ")),
  ];
  const keep: [number, number][] = [
    [0.5, 2.8],
    [b0, b0 + 3.2],
    [b0 + 3.7, 18],
    [18.6, 28],
  ];
  return { t, words, attempt: [a0, a1] as [number, number], resume: b0, keep };
}

const overlap = (a: { start: number; end: number }, b: [number, number]) => Math.max(0, Math.min(a.end, b[1]) - Math.max(a.start, b[0]));

function plan(scene: ReturnType<typeof retakeScene>, settings = {}) {
  const a = analyzeFrames(measureFrames(scene.t.data, SR, 0));
  return planCuts({ words: scene.words, start: 0, end: 30, audio: a, pcm: { data: scene.t.data, sampleRate: SR, start: 0 }, settings });
}

test("son : la tentative ratée est retirée en entier, la reprise et la respiration gardées, une vraie pause reste", () => {
  const scene = retakeScene();
  const { retakes, cuts } = plan(scene);
  assert.equal(retakes.length, 1, JSON.stringify(retakes));
  const r = retakes[0];
  assert.equal(r.kind, "restart");
  assert.ok(r.auto, `coupée d'office (certitude ${r.confidence})`);
  assert.equal(r.removed, "Bonjour, aujourd'hui nous allons...");
  // Toute la tentative est dans la coupe ; aucun mot gardé n'est touché (marge de 40 ms).
  assert.ok(r.cut.start <= scene.attempt[0] - 0.03 && r.cut.end >= scene.attempt[1], `${r.cut.start}–${r.cut.end}`);
  for (const k of scene.keep) assert.ok(overlap(r.cut, [k[0] - 0.035, k[1] + 0.035]) === 0, `mot gardé touché : ${k}`);
  // Respiration avant la reprise : gardée entière.
  assert.ok(r.cut.end <= scene.resume - 0.4, `respiration gardée (coupe jusqu'à ${r.cut.end})`);
  // Pause restante entre « monde. » et la reprise : ni collée, ni trou (pauses raccourcies comprises).
  const applied = activeCuts({ tighten: { enabled: true, cuts, retakes, engine: TIGHTEN_ENGINE, basis: "audio" } });
  const left = scene.resume - 2.8 - applied.reduce((s, c) => s + overlap(c, [2.8, scene.resume]), 0);
  assert.ok(left >= 0.3 && left <= 1.4, `pause restante : ${left.toFixed(2)} s`);
  // Raccord vérifié (fondu enregistré), coupes triées sans chevauchement.
  assert.ok((r.cut.fade ?? 0) > 0);
  for (let i = 1; i < applied.length; i++) assert.ok(applied[i].start >= applied[i - 1].end - 1e-9);
});

test("son : reprise enchaînée sans pause (hésitation naturelle) ou réglage désactivé : rien de proposé", () => {
  // Tentative et reprise dans le même souffle : impossible à séparer proprement → gardée.
  const glued = retakeScene({ gap: 0.02, breath: false });
  const r = plan(glued);
  assert.equal(r.retakes.length, 0);
  assert.ok(r.report.retakes.some((x) => x.verdict === "natural" || /calme|collée|enchaînée/.test(x.reason)), JSON.stringify(r.report.retakes));
  assert.equal(plan(retakeScene(), { retakes: false }).retakes.length, 0, "réglage « Repérer les prises ratées » coupé");
  // Mêmes mots, sans le son : aucune proposition (rien ne prouve que la tentative se détache).
  const scene = retakeScene();
  assert.equal(planCuts({ words: scene.words, start: 0, end: 30 }).retakes.length, 0);
});

test("son : insistance rhétorique dans l'enregistrement : rien de coupé", () => {
  const t = new Track(20).background(0.002, 0.003);
  t.speech(0.5, 2.2).speech(2.9, 4.8).speech(5.5, 19);
  const words: TextWord[] = [
    ...wordsFor(0.5, 2.2, ["On", "ne", "lâche", "rien."]),
    ...wordsFor(2.9, 4.8, ["On", "ne", "lâche", "rien", "!"]),
    ...wordsFor(5.5, 19, "et on continue comme ça jusqu'au bout de la saison avec toute l'équipe.".split(" ")),
  ];
  const a = analyzeFrames(measureFrames(t.data, SR, 0));
  const { retakes } = planCuts({ words, start: 0, end: 20, audio: a, pcm: { data: t.data, sampleRate: SR, start: 0 } });
  assert.equal(retakes.length, 0);
});

// ---------------------------------------------------------------------------------------------
// Dans le clip : appliquer, annuler, continuité de l'image
// ---------------------------------------------------------------------------------------------

const retake = (over: Partial<Retake> = {}): Retake => ({
  id: "3.50>5.70",
  kind: "restart",
  cut: { start: 3.46, end: 5.6, kind: "retake", fade: 0.025 },
  auto: true,
  confidence: 0.9,
  removed: "Bonjour, aujourd'hui nous allons...",
  kept: "Bonjour, aujourd'hui je vais vous montrer",
  ...over,
});

function clipWith(tighten: Partial<Tighten>, composition?: Composition): Clip {
  const clip = createClip(0, 30);
  return {
    ...clip,
    tighten: { enabled: true, cuts: [], engine: TIGHTEN_ENGINE, basis: "audio", range: [0, 30], ...tighten },
    ...(composition ? { composition } : {}),
  };
}

test("clip : prise ratée certaine coupée (remplace les pauses qu'elle touche), annulable, choix gardé au recalcul", () => {
  const silences = [
    { start: 3.0, end: 3.3, kind: "silence" as const },
    { start: 5.1, end: 5.4, kind: "silence" as const }, // dans la tentative retirée
    { start: 12, end: 12.5, kind: "silence" as const },
  ];
  const clip = clipWith({ cuts: silences, retakes: [retake()] });
  assert.deepEqual(
    activeCuts(clip).map((c) => [c.start, c.end, c.kind]),
    [
      [3.0, 3.3, "silence"],
      [3.46, 5.6, "retake"],
      [12, 12.5, "silence"],
    ],
  );
  assert.ok(Math.abs(outputDuration(clip) - (30 - 0.3 - 2.14 - 0.5)) < 1e-6);
  // « Garder » : la tentative revient, les pauses calculées aussi.
  const kept = { ...clip, tighten: chooseRetake(clip.tighten!, "3.50>5.70", false) };
  assert.deepEqual(activeCuts(kept), silences);
  assert.equal(retakeStates(kept)[0].applied, false);
  // Recalcul (réglage changé, nouvelle version…) : le choix de l'utilisateur reste.
  const recomputed = withUserChoices({ ...clip.tighten!, cuts: silences.slice(0, 1) }, kept.tighten);
  assert.equal(recomputed.retakeChoices?.["3.50>5.70"], false);
  assert.equal(pendingTighten(true, {}, kept.tighten!.retakeChoices).retakeChoices?.["3.50>5.70"], false);
  // Sous-titres : les mots de la tentative retirée disparaissent.
  const withSubs: Clip = {
    ...clip,
    subtitles: {
      style: "classic",
      cues: [{ start: 3.5, end: 9, text: "Bonjour nous allons Bonjour je vais", words: say("Bonjour nous allons Bonjour je vais", [3.5, 3.9, 4.4, 5.7, 6.1, 6.5]) }],
    } as Clip["subtitles"],
  };
  assert.equal(displayClip(withSubs).subtitles!.cues[0].text, "Bonjour je vais");
});

function say(text: string, starts: number[]) {
  return text.split(" ").map((t, i) => ({ text: t, start: starts[i], end: starts[i] + 0.3 }));
}

test("clip : prise ratée « à vérifier » proposée mais pas coupée ; « Couper » l'applique", () => {
  const clip = clipWith({ retakes: [retake({ auto: false, confidence: 0.6 })] });
  assert.deepEqual(activeCuts(clip), []);
  const cut = { ...clip, tighten: chooseRetake(clip.tighten!, "3.50>5.70", true) };
  assert.equal(activeCuts(cut).length, 1);
  // Interrupteur général coupé : plus rien n'est retiré.
  assert.deepEqual(activeCuts({ ...cut, tighten: { ...cut.tighten!, enabled: false } }), []);
});

test("continuité de l'image : pas de coupe d'office qui laisserait un bout de plan de moins de 0,2 s", () => {
  assert.equal(videoJoinIssue({ start: 3.46, end: 5.6 }, [5.7]), "after");
  assert.equal(videoJoinIssue({ start: 3.46, end: 5.6 }, [3.35]), "before");
  assert.equal(videoJoinIssue({ start: 3.46, end: 5.6 }, [4.2, 9]), null, "changement de plan dans la coupe : raccord net");
  const composition = {
    version: 1,
    kind: "classic",
    segments: [],
    auto: true,
    structure: {
      version: 1,
      engine: 15,
      sensitivity: "balanced",
      shots: [
        { start: 0, end: 5.7, confidence: 1 },
        { start: 5.7, end: 30, confidence: 0.9 },
      ],
      edited: false,
    },
  } as Composition;
  const clip = clipWith({ retakes: [retake()] }, composition);
  const [state] = retakeStates(clip);
  assert.ok(!state.applied && state.videoIssue, "gardée : plan trop court à l'image");
  assert.equal(activeCuts(clip).length, 0);
  // L'utilisateur peut quand même couper.
  assert.equal(activeCuts({ ...clip, tighten: chooseRetake(clip.tighten!, "3.50>5.70", true) }).length, 1);
});

test("clip court : la coupe d'office ne fait pas passer le clip sous 15 s (proposée seulement)", () => {
  const t = new Track(16.5).background(0.002, 0.003);
  t.speech(0.4, 2.4).speech(3.1, 5.6, 150).breath(5.75, 6.15).speech(6.3, 9.5, 150).speech(10, 16.2);
  const words: TextWord[] = [
    ...wordsFor(0.4, 2.4, ["Salut", "tout", "le", "monde."]),
    ...wordsFor(3.1, 5.6, ["Bonjour,", "aujourd'hui", "nous", "allons..."]),
    ...wordsFor(6.3, 9.5, ["Bonjour,", "aujourd'hui", "je", "vais", "vous", "montrer", "le", "projet."]),
    ...wordsFor(10, 16.2, "on commence par les chiffres de la semaine tout de suite.".split(" ")),
  ];
  const a = analyzeFrames(measureFrames(t.data, SR, 0));
  const { retakes } = planCuts({ words, start: 0, end: 16.5, audio: a, pcm: { data: t.data, sampleRate: SR, start: 0 } });
  assert.equal(retakes.length, 1);
  assert.equal(retakes[0].auto, false);
});
