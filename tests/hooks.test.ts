import assert from "node:assert/strict";
import { test } from "node:test";
import { emojiOnly, pickEmojis, stripEmojis, visualLength } from "../src/lib/emoji";
import {
  hookCharBudget,
  numbersIn,
  parseHookPlan,
  pickHook,
  properNouns,
  spokenNumbers,
  tidyHookText,
  vetHook,
} from "../src/lib/ai/hooks";
import { buildEditorialMoments } from "../src/lib/ai/moments";
import { explainMoment } from "../src/lib/ai/explain";
import { clipFromMoment } from "../src/lib/journey";
import { parseHook } from "../src/lib/video/overlays";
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
const LATER = ["Merci à Paris et à tous ceux qui sont passés depuis."];
const WORDS = speak([...STORY, ...LATER]);
const at = (text: string) => WORDS.find((w) => w.text === text)!;
const START = at("Il").start;
const END = at("mardi.").end;
const PASSAGE = STORY.join(" ");
const KNOWN = [...STORY, ...LATER].join(" ");

// ---------- Émojis ----------

test("émojis : composés, drapeaux, touches ; 2 au plus, sans doublon ; ™ n'en est pas un", () => {
  assert.deepEqual(pickEmojis(["😳😳", "👨‍👩‍👧", "🇫🇷"]), ["😳", "👨‍👩‍👧"]);
  assert.deepEqual(pickEmojis(["1️⃣", "👍🏽", "❤️"], 3), ["1️⃣", "👍🏽", "❤️"]);
  assert.deepEqual(pickEmojis(["Marque™ ©", 42, null]), []);
  assert.equal(stripEmojis("Il a tout perdu 😳 en 1 nuit 💸"), "Il a tout perdu en 1 nuit");
  assert.equal(visualLength("Oui 😳"), 6, "un émoji compte pour deux caractères");
  assert.ok(emojiOnly("😳💸") && !emojiOnly("nuit😳") && !emojiOnly(""));
});

test("mise en page : un émoji reste collé au mot qui le précède", () => {
  assert.deepEqual(parseHook("Personne n'est venu 😳 💔"), ["Personne", "n'est", "venu 😳 💔"]);
  assert.deepEqual(parseHook("🔥 Le premier jour"), ["🔥 Le", "premier", "jour"]);
});

// ---------- Contrôles ----------

test("mise au propre : émojis, hashtags, guillemets et point final retirés, majuscule", () => {
  assert.equal(tidyHookText("« personne n'est venu. » 😳 #boulangerie"), "Personne n'est venu");
  assert.equal(tidyHookText("Et ensuite..."), "Et ensuite…");
  assert.equal(tidyHookText(42), "");
  assert.equal(tidyHookText("x".repeat(90)), "", "trop longue");
});

test("chiffres : écrits ou dits en toutes lettres", () => {
  assert.deepEqual(numbersIn("2 000 € et 2,5 % à 19h"), ["2000", "2.5", "19"]);
  assert.deepEqual(numbersIn("1 million, 3 milliards, 10k"), ["1000000", "3000000000", "10000"]);
  assert.ok(spokenNumbers("un million").includes("1000000"));
  assert.ok(!spokenNumbers("dix-neuf").includes("10"), "dix-neuf ne vaut pas dix");
  const spoken = spokenNumbers("à dix-neuf heures, quatre-vingt-dix clients, deux mille vingt-quatre");
  for (const n of ["19", "90", "2024"]) assert.ok(spoken.includes(n), n);
  assert.ok(spokenNumbers("trois ans").includes("3"));
});

test("noms propres : seulement ceux qui ne commencent pas une phrase", () => {
  assert.deepEqual(properNouns("Elle vit à Paris. Puis Lyon ? Non, l'Élysée"), ["Paris", "Lyon", "Élysée"]);
});

test("accroche fidèle acceptée ; chiffre ou nom inventé, formule creuse, majuscules : refusés", () => {
  assert.deepEqual(vetHook("Personne n'est venu le premier jour", PASSAGE, KNOWN), { ok: true });
  assert.deepEqual(vetHook("Une cliente à 19h a tout changé", PASSAGE, KNOWN), { ok: true }, "« dix-neuf heures »");
  assert.deepEqual(vetHook("De 0 client à 4 boutiques", PASSAGE + " zéro", KNOWN), { ok: true });
  assert.deepEqual(vetHook("Merci la ville de Paris", PASSAGE, KNOWN), { ok: true }, "nom dit ailleurs dans la vidéo");
  const refused = (text: string) => {
    const v = vetHook(text, PASSAGE, KNOWN);
    assert.equal(v.ok, false, text);
    return v.ok ? "" : v.reason;
  };
  assert.match(refused("Elle a gagné 1 million en 10 jours"), /chiffre absent du passage \(« 1 million »\)/);
  assert.match(refused("Une cliente nommée Martine a tout changé"), /nom absent de la vidéo \(« Martine »\)/);
  assert.match(refused("Vous n'allez pas croire cette histoire"), /passe-partout/);
  assert.match(refused("Attendez la fin"), /passe-partout/);
  assert.match(refused("You won't believe what she said"), /passe-partout/);
  assert.match(refused("PERSONNE N'EST VENU"), /majuscules/);
  assert.match(refused("Incroyable"), /trop courte/);
});

// ---------- Proposition de l'IA ----------

const plan = (over: Record<string, unknown> = {}) => ({
  idea: "Le premier jour, personne ; le soir, une phrase qui change tout",
  angle: "curiosity",
  basis: "le premier jour personne n'est venu",
  variants: [
    { text: "Le premier jour, personne n'est venu", emojis: ["😶", "😶", "💔", "🥐"] },
    { text: "Zéro client 😳", emojis: [] },
    { text: "Vous n'allez pas croire cette histoire", emojis: ["🤯"] },
    { text: "La phrase qui a sauvé sa boulangerie", emojis: ["❤️"] },
  ],
  ...over,
});
const ctx = { words: WORDS, start: START, end: END };

test("proposition contrôlée : appui vérifié, formulations retenues avec 2 émojis au plus", () => {
  const p = parseHookPlan(plan(), ctx)!;
  assert.equal(p.exact, true);
  assert.equal(p.basis, "Le premier jour personne n’est venu");
  assert.equal(p.angle, "curiosity");
  assert.deepEqual(p.hooks, [
    "Le premier jour, personne n'est venu 😶💔",
    "Zéro client 😳",
    "La phrase qui a sauvé sa boulangerie ❤️",
  ]);
  assert.equal(p.issues.length, 1);
  assert.match(p.issues[0], /passe-partout/);
});

test("proposition sans appui réel dans le passage : toutes les formulations écartées", () => {
  const p = parseHookPlan(plan({ basis: "elle a gagné au loto le lendemain matin" }), ctx)!;
  assert.deepEqual(p.hooks, []);
  assert.match(p.issues[0], /aucune phrase retrouvée/);
  const vague = parseHookPlan(plan({ basis: "Le premier jour, vraiment personne n'est venu" }), ctx)!;
  assert.equal(vague.exact, false, "appui à quelques mots près : accepté, mais pas comme citation");
  assert.equal(vague.hooks.length, 3);
  assert.equal(parseHookPlan("n'importe quoi", ctx), null);
});

// ---------- Longueur adaptée à l'écran ----------

test("longueur adaptée au format : la meilleure formulation qui tient, sinon la plus courte", () => {
  assert.ok(hookCharBudget("9:16") >= 45 && hookCharBudget("9:16") <= 55, String(hookCharBudget("9:16")));
  assert.ok(hookCharBudget("1:1") < hookCharBudget("16:9"));
  const long = "Ce qu'une vieille dame m'a dit ce soir-là ❤️";
  const short = "Zéro client 😳";
  assert.equal(pickHook([long, short], "9:16"), long);
  assert.equal(pickHook([long, short], "1:1"), short, "carré : moins de place");
  assert.equal(pickHook(["x".repeat(70), "y".repeat(60)], "9:16"), "y".repeat(60));
  assert.equal(pickHook([], "9:16"), "");
});

// ---------- De bout en bout ----------

const aiMoment = (over: Record<string, unknown> = {}) => ({
  start: START,
  end: END,
  candidate: "",
  title: "La boulangerie vide",
  formats: [{ id: "storytelling", fit: 9 }],
  audience: { interests: ["entrepreneuriat"], prerequisites: "aucune", motivation: "courage", connivance: "premier jour" },
  scores: { formatFit: 9, audience: 8, hook: 8, narrative: 9, originality: 6, trends: 3 },
  penalties: [],
  hookPlan: plan(),
  hook: "le premier jour personne n'est venu",
  progression: "échec → rencontre → réussite",
  cuts: [],
  justification: "Histoire complète.",
  confidence: "high",
  ...over,
});
const ectx = { words: WORDS, duration: 200, length: { min: 10, max: 40 }, count: 3 };

test("moment : accroche rédigée retenue, angle et appui conservés, explication", () => {
  const [m] = buildEditorialMoments([aiMoment()], ectx);
  assert.equal(m.hook, "Le premier jour, personne n'est venu 😶💔");
  assert.equal(m.hooks?.length, 3);
  assert.equal(m.hookAngle, "curiosity");
  assert.equal(m.hookBasis, "Le premier jour personne n’est venu");
  assert.equal(m.editorial!.hookRejected, false);
  const explained = explainMoment(m, { words: WORDS });
  assert.ok(explained.strengths.some((s) => s.startsWith("Accroche rédigée par l'IA (curiosité)")), explained.strengths.join(" | "));
});

test("moment : aucune formulation retenue → repli sur la phrase dite, raison affichée", () => {
  const bad = plan({ variants: [{ text: "Elle a gagné 7 millions", emojis: [] }] });
  const [m] = buildEditorialMoments([aiMoment({ hookPlan: bad })], ectx);
  assert.equal(m.hook, "Le premier jour personne n’est venu");
  assert.equal(m.hooks, undefined);
  assert.equal(m.editorial!.hookRejected, true);
  assert.match(m.editorial!.hookIssues![0], /chiffre absent/);
  const explained = explainMoment(m, { words: WORDS });
  assert.ok(explained.strengths.some((s) => s.startsWith("Accroche citée mot pour mot")));
});

test("extrait créé depuis un moment : formulation adaptée au format, autres proposées", () => {
  const [m] = buildEditorialMoments([aiMoment()], ectx);
  const clip = clipFromMoment(m, "9:16", null);
  assert.equal(clip.hook?.text, m.hook);
  assert.deepEqual(clip.hook?.ideas, m.hooks);
  const old = clipFromMoment({ start: 0, end: 20, hook: "Citation exacte" }, "9:16", null);
  assert.deepEqual(old.hook, { text: "Citation exacte", duration: null }, "ancienne analyse : inchangé");
});

test("l'IA ne voit pas l'intérêt d'une accroche : pas de texte à l'écran, raison et idées gardées, pas un défaut", () => {
  const p = parseHookPlan(plan({ useful: false, skipReason: "Le but est visible dès la première seconde." }), ctx)!;
  assert.equal(p.skip, "Le but est visible dès la première seconde.");
  assert.equal(p.hooks.length, 3, "formulations toujours proposées");
  assert.equal(parseHookPlan(plan({ useful: true, skipReason: "" }), ctx)!.skip, null);
  assert.equal(parseHookPlan(plan(), ctx)!.skip, null, "ancienne réponse sans le champ : accroche voulue");

  const [m] = buildEditorialMoments([aiMoment({ hookPlan: plan({ useful: false, skipReason: "Le but est visible dès la première seconde." }) })], ectx);
  assert.equal(m.hookSkip, "Le but est visible dès la première seconde.");
  assert.equal(m.editorial!.hookRejected, false);
  const clip = clipFromMoment(m, "9:16", null);
  assert.equal(clip.hook?.text, "", "rien d'affiché");
  assert.deepEqual(clip.hook?.ideas, m.hooks, "idées gardées pour l'ajouter d'un clic");
  // Sans aucune formulation retenue : pas d'accroche du tout.
  assert.equal(clipFromMoment({ start: 0, end: 20, hook: "", hookSkip: "" }, "9:16", null).hook, undefined);
});
