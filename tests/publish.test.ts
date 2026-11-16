import assert from "node:assert/strict";
import { test } from "node:test";
import {
  hashtagIssue,
  isPublishTexts,
  parsePublish,
  publishBlock,
  tidyDescription,
  tidyHashtag,
  tidyTitle,
} from "../src/lib/ai/publish";
import { buildEditorialMoments } from "../src/lib/ai/moments";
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

const SENTENCES = [
  "Le premier jour de ma boulangerie personne n'est venu.",
  "J'avais préparé trois cents croissants pour rien.",
  "Le soir une cliente est passée et m'a dit de ne pas lâcher.",
  "Six mois plus tard la file d'attente faisait le tour de la rue à Lyon.",
  "Ce soir-là j'ai compris que tout tient à une personne qui croit en vous.",
  "Depuis je garde toujours un croissant pour elle le matin.",
];
const words = speak(SENTENCES);
const end = words[words.length - 1].end;
const ctx = { words, start: 0, end, known: ["Lyon"] };

const good = {
  tiktok: {
    title: "Personne n'est venu le premier jour",
    description: "Trois cents croissants pour rien… puis une cliente a tout changé. Et vous, qui a cru en vous ?",
    hashtags: ["#boulangerie", "#entrepreneuriat", "#Lyon", "#fyp"],
  },
  reels: {
    title: "Le jour où une cliente m'a dit de ne pas lâcher",
    description: "Ouvrir une boulangerie et voir la salle vide le premier jour. Ce qu'une cliente m'a dit ce soir-là.",
    hashtags: ["boulangerie", "#motivation", "#commerce local"],
  },
  shorts: {
    title: "Ouvrir une boulangerie : le premier jour vide",
    description: "Une boulangère raconte son premier jour sans client et la phrase qui l'a fait tenir.",
    hashtags: ["#boulangerie", "#entrepreneur", "#shorts"],
  },
};

test("textes de publication : chaque réseau garde sa propre version", () => {
  const r = parsePublish(good, ctx);
  assert.ok(r);
  assert.equal(r.texts.tiktok.title, "Personne n'est venu le premier jour");
  assert.equal(r.texts.reels.title, "Le jour où une cliente m'a dit de ne pas lâcher");
  assert.notEqual(r.texts.tiktok.description, r.texts.shorts.description);
  // Hashtags nettoyés : « # » ajouté, espaces retirés, nom propre cité gardé.
  assert.deepEqual(r.texts.reels.hashtags, ["#boulangerie", "#motivation", "#commercelocal"]);
  assert.ok(r.texts.tiktok.hashtags.includes("#Lyon"));
});

test("textes de publication : chiffre ou nom inventé écarté, repli sur un autre réseau", () => {
  const r = parsePublish(
    {
      ...good,
      tiktok: {
        title: "Elle a gagné 1 million grâce à une cliente",
        description: "Trois cents croissants pour rien. Aujourd'hui elle en vend 5000 par jour.",
        hashtags: ["#boulangerie", "#ElonMusk", "#top10"],
      },
    },
    ctx,
  );
  assert.ok(r);
  // Titre inventé → titre d'un autre réseau, déjà contrôlé.
  assert.equal(r.texts.tiktok.title, good.reels.title);
  // La phrase au chiffre inventé est retirée, le reste est gardé.
  assert.equal(r.texts.tiktok.description, "Trois cents croissants pour rien.");
  assert.ok(!r.texts.tiktok.hashtags.includes("#ElonMusk"));
  assert.ok(!r.texts.tiktok.hashtags.includes("#top10"));
  // Moins de 3 hashtags valables : complétés par ceux des autres réseaux (jamais inventés).
  assert.ok(r.texts.tiktok.hashtags.length >= 3);
  assert.ok(r.issues.some((i) => i.includes("chiffre")));
  assert.ok(r.issues.some((i) => i.includes("ElonMusk")));
});

test("textes de publication : formule creuse écartée", () => {
  const r = parsePublish(
    { ...good, shorts: { ...good.shorts, title: "Vous n'allez pas y croire" } },
    ctx,
  );
  assert.ok(r);
  assert.notEqual(r.texts.shorts.title, "Vous n'allez pas y croire");
});

test("textes de publication : rien d'exploitable → null", () => {
  assert.equal(parsePublish(undefined, ctx), null);
  assert.equal(parsePublish({ tiktok: {}, reels: {}, shorts: {} }, ctx), null);
});

test("mise au propre : titre, description, hashtag", () => {
  assert.equal(tidyTitle(" « premier jour sans client. » #boulangerie ", 80), "Premier jour sans client");
  assert.equal(tidyTitle("x".repeat(120), 100), "");
  const long = "Une première phrase courte. Une seconde phrase beaucoup plus longue qui ne tiendra pas.";
  assert.equal(tidyDescription(long, 40), "Une première phrase courte.");
  assert.equal(tidyHashtag("commerce local"), "#commercelocal");
  assert.equal(tidyHashtag("#"), "");
  assert.equal(tidyHashtag("#123"), "");
  assert.equal(hashtagIssue("#boulangerie", "", ""), null);
  assert.ok(hashtagIssue("#ElonMusk", "", "boulangerie"));
});

test("tout copier : titre, description puis hashtags", () => {
  assert.equal(
    publishBlock({ title: "Titre", description: "Description.", hashtags: ["#a1", "#b2"] }),
    "Titre\n\nDescription.\n\n#a1 #b2",
  );
  assert.equal(publishBlock({ title: "Titre", description: "", hashtags: [] }), "Titre");
});

test("textes gardés : forme vérifiée à la relecture", () => {
  const r = parsePublish(good, ctx)!;
  assert.ok(isPublishTexts(r.texts));
  assert.ok(!isPublishTexts({ tiktok: { title: "a" } }));
  assert.ok(!isPublishTexts(null));
});

test("analyse : chaque clip reçoit ses propres textes, issus du même appel", () => {
  const second = speak(
    [
      "Mon associé voulait tout vendre au bout d'un an.",
      "On s'est disputés pendant une nuit entière dans la cuisine.",
      "Au matin on a décidé de lancer une seule recette.",
      "Cette recette fait aujourd'hui la moitié de nos ventes.",
      "Parfois il faut réduire pour grandir.",
      "Je le referais sans hésiter une seule seconde.",
    ],
    end + 5,
  );
  const all = [...words, ...second];
  const raw = (start: number, stop: number, label: string) => ({
    start,
    end: stop,
    title: label,
    scores: { formatFit: 7, audience: 7, hook: 7, narrative: 7, originality: 6, trends: 2 },
    penalties: [],
    formats: [{ id: "storytelling", fit: 8 }],
    confidence: "medium",
    hookPlan: null,
    publish: {
      tiktok: { title: `${label}, en une minute`, description: `${label}, raconté en une minute.`, hashtags: ["#boulangerie", "#histoire", "#commerce"] },
      reels: { title: `${label}, son histoire`, description: `${label}, tel qu'elle le raconte.`, hashtags: ["#boulangerie", "#vrai", "#métier"] },
      shorts: { title: `${label} : ce qui a changé`, description: `${label}, en clair.`, hashtags: ["#boulangerie", "#entrepreneur", "#conseil"] },
    },
  });
  const moments = buildEditorialMoments(
    [raw(0, end, "Premier jour vide"), raw(second[0].start, second[second.length - 1].end, "Une seule recette")],
    { words: all, duration: second[second.length - 1].end + 2, length: { min: 15, max: 45 }, count: 3 },
  );
  assert.equal(moments.length, 2);
  const titles = moments.map((m) => m.publish?.tiktok.title).sort();
  assert.deepEqual(titles, ["Premier jour vide, en une minute", "Une seule recette, en une minute"]);
  for (const m of moments) {
    assert.ok(m.publish);
    assert.notEqual(m.publish.tiktok.title, m.publish.shorts.title);
  }
});

test("analyse ancienne (sans textes de publication) : rien d'inventé côté application", () => {
  const moments = buildEditorialMoments(
    [{ start: 0, end, title: "Premier jour", score: 70, reason: "", hook: "" }],
    { words, duration: end + 2, length: { min: 15, max: 45 }, count: 3 },
  );
  assert.equal(moments.length, 1);
  assert.equal(moments[0].publish, undefined);
});
