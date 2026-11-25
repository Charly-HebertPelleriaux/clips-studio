/**
 * Sous-titres viraux (mots colorés selon leur sens, émojis, apparition mot par mot) et couleur
 * du mot prononcé en karaoké.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import { createClip, type Clip, type SubtitleCue, type Subtitles } from "../src/lib/edit-plan";
import { clipFromMoment } from "../src/lib/journey";
import { allowedSubtitles } from "../src/lib/offer";
import { captionFrame, captionPages, captionRectAt, drawOverlays, highlightColor, textOn } from "../src/lib/video/overlays";
import { describePage, keyWord, lexKey, markWords, planViral, TONE_COLORS } from "../src/lib/video/viral";

const words = (text: string) => text.split(" ").map((t) => ({ text: t }));
const marks = (text: string) =>
  markWords(words(text)).map((m, i) => `${text.split(" ")[i]}:${m.tone ?? "-"}${m.emoji ? `:${m.emoji}` : ""}`);

/** Sous-titre minuté : un mot toutes les `step` secondes à partir de `start`. */
function cue(text: string, start: number, step = 0.4): SubtitleCue {
  const ws = text.split(" ").map((t, i) => ({ text: t, start: start + i * step, end: start + i * step + step * 0.9 }));
  return { start, end: start + ws.length * step, text, words: ws };
}

test("forme de recherche : minuscules, sans accents, élision et ponctuation retirées", () => {
  assert.equal(lexKey("Génial !"), "genial");
  assert.equal(lexKey("l’argent"), "argent");
  assert.equal(lexKey("J'adore"), "adore");
  assert.equal(lexKey("qu’incroyable"), "incroyable");
  assert.equal(lexKey("Cœur"), "coeur");
  assert.equal(lexKey("aujourd’hui"), "aujourdhui");
});

test("sens des mots : rouge pour la colère et le négatif, vert pour le positif, jaune pour ce qui frappe", () => {
  assert.deepEqual(marks("je déteste ça"), ["je:-", "déteste:negative:😡", "ça:-"]);
  assert.deepEqual(marks("c’est génial"), ["c’est:-", "génial:positive:🔥"]);
  assert.deepEqual(marks("bravo à vous"), ["bravo:positive:👏", "à:-", "vous:-"]);
  assert.deepEqual(marks("gagner de l’argent"), ["gagner:positive:🏆", "de:-", "l’argent:strong:💰"]);
  assert.deepEqual(marks("100 personnes"), ["100:strong", "personnes:-"]);
  assert.deepEqual(marks("seulement 50€"), ["seulement:-", "50€:strong:💰"]);
  assert.deepEqual(marks("I hate this"), ["I:-", "hate:negative:😡", "this:-"]);
  assert.deepEqual(marks("so funny"), ["so:-", "funny:positive:😂"]);
});

test("contexte : négation, expressions figées, « j’ai » n’est pas « AI »", () => {
  assert.deepEqual(marks("pas génial"), ["pas:-", "génial:negative"], "positif nié : négatif, sans émoji");
  assert.deepEqual(marks("j’aime pas"), ["j’aime:negative", "pas:-"]);
  assert.deepEqual(marks("je n’aime"), ["je:-", "n’aime:negative"]);
  assert.deepEqual(marks("pas mauvais"), ["pas:-", "mauvais:-"], "négatif nié : neutre");
  assert.deepEqual(marks("sans problème"), ["sans:-", "problème:-"]);
  assert.deepEqual(marks("pas mal"), ["pas:-", "mal:positive"]);
  assert.deepEqual(marks("not bad"), ["not:-", "bad:positive"]);
  assert.deepEqual(marks("nulle part"), ["nulle:-", "part:-"]);
  assert.deepEqual(marks("j’ai vu"), ["j’ai:-", "vu:-"]);
  assert.deepEqual(marks("l’IA arrive"), ["l’IA:-", "arrive:-"], "élision : seule la forme en capitales seule compte");
  assert.deepEqual(marks("IA partout"), ["IA:-:🤖", "partout:-"]);
  // « pas » après une virgule : une autre proposition.
  const comma = markWords([{ text: "génial", pause: true }, { text: "pas" }, { text: "vrai" }]);
  assert.equal(comma[0].tone, "positive");
});

test("sobriété : deux couleurs et un émoji au plus par page, émojis espacés", () => {
  const cues = [
    cue("je déteste les arnaques", 0), // « déteste » à 0,4 s ; « arnaques » à 1,2 s : trop tôt pour un 2e émoji
    cue("c’est génial", 2.0), // « génial » à 2,4 s : 2 s après le précédent, émoji permis
    cue("vraiment génial", 4.5), // « génial » à 4,9 s : 🔥 encore, trop tôt (même émoji)
  ];
  const plan = planViral(cues);
  const shown = cues.flatMap((c) => captionPages(c, "viral").map((p) => describePage(p.words, plan.get(p)!)));
  assert.deepEqual(shown, [
    "je déteste[negative] 😡",
    "les arnaques[negative]",
    "c’est génial[positive] 🔥",
    "vraiment génial[positive]", // « vraiment » seul passerait trop vite : fusionné avec la suite
  ]);
  for (const [page, m] of plan) {
    assert.ok(m.filter((x) => x.tone).length <= 2, "deux couleurs au plus");
    assert.ok(m.filter((x) => x.emoji).length <= 1, "un émoji au plus");
    assert.equal(m.length, page.words.length);
  }
});

test("le même émoji ne revient pas tout de suite ; le sens passe avant les mots forts", () => {
  const plan = planViral([cue("génial", 0), cue("top", 3), cue("excellent", 6)]);
  const emojis = [...plan.values()].map((m) => m[0].emoji);
  assert.deepEqual(emojis, ["🔥", null, "🔥"], "🔥, puis rien à 3 s, puis 🔥 à 6 s");
  const c = cue("top 100 génial", 0);
  assert.equal(captionPages(c, "viral").length, 1);
  const m = planViral([c]).values().next().value!;
  assert.deepEqual(
    m.map((x) => x.tone),
    ["positive", null, "positive"],
    "« top » et « génial » (positifs) coloriés plutôt que « 100 » (fort)",
  );
});

test("phrases longues : de la couleur sur presque chaque page, sens d'abord, mot-clé sinon", () => {
  const shown = (text: string) => {
    const c = cue(text, 0);
    const plan = planViral([c]);
    return captionPages(c, "viral").map((p) => describePage(p.words, plan.get(p)!));
  };
  assert.deepEqual(shown("hey where is your friend? his phone, his phone!"), [
    "hey where is", // que des mots courts ou des mots-outils : pas de couleur
    "your friend?[strong]",
    "his phone[positive] 📱", // couleur d'accent suivante (vert), puis rouge
    "his phone![negative]",
  ]);
  assert.deepEqual(shown("je déteste quand on me ment, mais là c'est vraiment génial"), [
    "je déteste[negative] 😡",
    "quand on me",
    "ment[strong] mais là", // « ment, » seul ne resterait que 0,4 s : fusionné avec la suite
    "c’est vraiment génial[positive] 🔥",
  ]);
});

test("viral, débit rapide : pages plus longues (deux lignes), jusqu'à 6 mots", () => {
  const pages = (text: string, step: number) => captionPages(cue(text, 0, step), "viral");
  const text = "hey where is your friend? his phone, his phone!";
  assert.ok(pages(text, 0.4).every((p) => p.words.length <= 3), "débit normal : 3 mots au plus");
  const fast = pages(text, 0.2);
  assert.deepEqual(fast.map((p) => p.words.map((w) => w.text).join(" ")), ["hey where is your friend?", "his phone his phone!"]);
  const c = cue(text, 0, 0.2);
  const plan = planViral([c]);
  assert.deepEqual(
    captionPages(c, "viral").map((p) => describePage(p.words, plan.get(p)!)),
    ["hey where is your friend?[strong]", "his phone[positive] 📱 his phone![positive]"],
    "le mot-clé répété est coloré à chaque fois",
  );
  for (const p of pages("un deux trois quatre cinq six sept huit neuf dix onze douze", 0.1)) {
    assert.ok(p.words.length <= 6, "6 mots au plus");
    assert.ok(p.words.reduce((n, w) => n + w.text.length + 1, -1) <= 30, "deux lignes au plus");
  }
});

test("viral, débit rapide : la page longue tient sur deux lignes, dans l'image", () => {
  const { ctx } = recordingCtx();
  const clip = (step: number) => ({
    ...createClip(10, 30, "9:16"),
    subtitles: { style: "viral" as const, cues: [cue("on est parti pour une aventure absolument folle", 10, step)] },
  });
  const one = captionRectAt(ctx, 1080, 1920, clip(0.5), 10.1, "x")!;
  const two = captionRectAt(ctx, 1080, 1920, clip(0.12), 10.1, "x")!;
  assert.ok(two.h > one.h * 1.6, `deux lignes (${one.h} → ${two.h})`);
  assert.ok(two.x >= 0 && two.x + two.w <= 1080, "dans la largeur de l'image");
});

test("prise de parole ordinaire : les couleurs d'accent alternent, jamais deux fois la même d'affilée", () => {
  const text =
    "alors aujourd'hui je vais vous montrer comment j'ai organisé ma journée de travail le matin je commence par une heure de lecture";
  const c = cue(text, 0, 0.32);
  const plan = planViral([c]);
  const tones = captionPages(c, "viral").map((p) => plan.get(p)!.find((m) => m.tone)?.tone ?? null);
  assert.ok(tones.filter(Boolean).length >= tones.length - 1, "de la couleur presque partout");
  assert.deepEqual(new Set(tones.filter(Boolean)), new Set(["strong", "positive", "negative"]), "jaune, vert et rouge");
  tones.forEach((t, i) => assert.ok(!t || t !== tones[i - 1], `pas deux fois ${t} de suite (page ${i})`));
});

test("mot-clé d'une page : le plus long, hors mots-outils et mots courts", () => {
  const w = (s: string) => s.split(" ").map((text) => ({ text }));
  assert.equal(keyWord(w("cette méthode marche")), 1);
  assert.equal(keyWord(w("on y va")), -1, "rien d'assez long");
  assert.equal(keyWord(w("avec vous dans")), -1, "que des mots-outils");
  assert.equal(keyWord(w("wait stop")), 0, "à égalité, le premier");
});

test("viral : pages de 3 mots courts au plus, coupées aux pauses", () => {
  const c = cue("On a testé cette méthode pendant un mois entier", 0);
  const pages = captionPages(c, "viral");
  assert.ok(pages.every((p) => p.words.length <= 3 && p.words.reduce((n, w) => n + w.text.length + 1, -1) <= 14));
  for (let i = 1; i < pages.length; i++) assert.equal(pages[i].start, pages[i - 1].end, "pas de trou");
});

test("viral : la page s'efface juste avant la suivante, la dernière avec le fondu habituel", () => {
  const c = cue("un deux trois quatre cinq six", 10, 0.5); // pages : 3 + 3 mots, la 2e à 11,5 s
  const subs: Subtitles = { style: "viral", cues: [c] };
  assert.equal(captionFrame(subs, 10.2)!.exit, 1);
  assert.ok(captionFrame(subs, 11.45)!.exit < 1 && captionFrame(subs, 11.45)!.exit > 0);
  assert.equal(captionFrame(subs, 12.9)!.exit, 1, "dernière page");
});

// ---------- Dessin ----------

/** Contexte de dessin qui note les textes écrits et leurs couleurs. */
function recordingCtx() {
  const calls: { op: string; text: string; fill: string; alpha: number }[] = [];
  const state = { font: "800 10px x", fillStyle: "#000", strokeStyle: "#000", globalAlpha: 1 };
  const stack: (typeof state)[] = [];
  const ctx = new Proxy(state as Record<string, unknown>, {
    get(target, key) {
      if (key === "measureText")
        return (s: string) => ({ width: s.length * Number(/(\d+(?:\.\d+)?)px/.exec(String(target.font))?.[1] ?? 10) * 0.55 });
      if (key === "fillText" || key === "strokeText")
        return (text: string) => calls.push({ op: key, text, fill: String(target.fillStyle), alpha: Number(target.globalAlpha) });
      // Dégradé : noté par sa couleur du milieu (celle du mot).
      if (key === "createLinearGradient") {
        const stops: string[] = [];
        return () => ({ addColorStop: (_: number, c: string) => stops.push(c), toString: () => stops[1] });
      }
      if (key === "save") return () => stack.push({ ...(target as typeof state) });
      if (key === "restore") return () => Object.assign(target, stack.pop());
      if (key in target) return target[key as string];
      return () => {};
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  });
  return { ctx: ctx as unknown as CanvasRenderingContext2D, calls };
}

function viralClip(text: string, start = 10): Clip {
  return { ...createClip(start, start + 20, "9:16"), subtitles: { style: "viral", cues: [cue(text, start, 0.5)] } };
}

test("viral : les mots apparaissent un à un, au rythme de la voix", () => {
  const clip = viralClip("je déteste ça");
  const drawn = (t: number) => {
    const { ctx, calls } = recordingCtx();
    drawOverlays(ctx, 1080, 1920, clip, t, "x");
    return [...new Set(calls.filter((c) => c.op === "fillText" && c.alpha > 0).map((c) => c.text))];
  };
  assert.deepEqual(drawn(10.0), ["JE"]);
  assert.deepEqual(drawn(10.6), ["JE", "DÉTESTE", "😡"]);
  assert.deepEqual(drawn(11.2), ["JE", "DÉTESTE", "ÇA", "😡"]);
});

test("viral : le mot négatif en rouge, les autres en blanc", () => {
  const { ctx, calls } = recordingCtx();
  drawOverlays(ctx, 1080, 1920, viralClip("je déteste ça"), 11.4, "x");
  // Dernier remplissage : le texte (avant lui, le relief sombre).
  const fill = (text: string) => calls.findLast((c) => c.op === "fillText" && c.text === text)?.fill;
  assert.equal(fill("DÉTESTE"), TONE_COLORS.negative);
  assert.equal(fill("JE"), "#ffffff");
  assert.equal(fill("ÇA"), "#ffffff");
});

test("viral : place réservée à l'émoji au-dessus du texte, toujours dans l'image", () => {
  const { ctx } = recordingCtx();
  const plain = captionRectAt(ctx, 1080, 1920, viralClip("on y va"), 10.6, "x")!;
  const withEmoji = captionRectAt(ctx, 1080, 1920, viralClip("je déteste ça"), 10.6, "x")!;
  assert.ok(withEmoji.h > plain.h, "plus haut avec l'émoji");
  assert.ok(Math.abs(withEmoji.y + withEmoji.h - (plain.y + plain.h)) < 1e-6, "le texte ne bouge pas : même bas");
  const top = { ...viralClip("je déteste ça"), subtitles: { ...viralClip("je déteste ça").subtitles!, place: { x: 0.5, y: 0 } } };
  const b = captionRectAt(ctx, 1080, 1920, top, 10.6, "x")!;
  assert.ok(b.y >= 0, `émoji dans l'image (${b.y})`);
});

test("karaoké : couleur du mot prononcé au choix, texte lisible dessus", () => {
  assert.equal(highlightColor({}), "#ff5a36", "orange de la marque par défaut");
  assert.equal(highlightColor({ highlight: "#3B82F6" }), "#3b82f6");
  assert.equal(highlightColor({ highlight: "bleu" }), "#ff5a36", "valeur illisible : orange");
  assert.equal(textOn("#ff5a36"), "#ffffff");
  assert.equal(textOn("#3b82f6"), "#ffffff");
  assert.equal(textOn("#ffd43b"), "#111113", "jaune : texte foncé");
  assert.equal(textOn("#ffffff"), "#111113");

  const clip: Clip = {
    ...createClip(10, 30, "9:16"),
    subtitles: { style: "karaoke", highlight: "#ffd43b", cues: [cue("un deux trois", 10, 0.5)] },
  };
  const { ctx, calls } = recordingCtx();
  const fills: string[] = [];
  const proxy = new Proxy(ctx as unknown as Record<string, unknown>, {
    get(target, key) {
      if (key === "fill") return () => fills.push(String(target.fillStyle));
      const v = target[key as string];
      return typeof v === "function" ? v : v;
    },
    set(target, key, value) {
      target[key as string] = value;
      return true;
    },
  }) as unknown as CanvasRenderingContext2D;
  drawOverlays(proxy, 1080, 1920, clip, 10.6, "x");
  assert.ok(fills.includes("#ffd43b"), "pastille jaune");
  assert.equal(calls.find((c) => c.op === "fillText" && c.text === "deux")?.fill, "#111113", "mot prononcé en foncé sur le jaune");
  assert.equal(calls.find((c) => c.op === "fillText" && c.text === "un")?.fill, "#ffffff");
});

test("hors Premium : karaoké et viral deviennent classiques ; la couleur est gardée", () => {
  const cues = [{ start: 0, end: 2, text: "bonjour" }];
  assert.deepEqual(allowedSubtitles({ style: "viral" as const, cues }, false), { style: "classic", cues });
  assert.deepEqual(allowedSubtitles({ style: "viral" as const, cues }, true), { style: "viral", cues });
  assert.deepEqual(allowedSubtitles({ style: "karaoke" as const, cues, highlight: "#3b82f6" }, false), {
    style: "classic",
    cues,
    highlight: "#3b82f6",
  });
});

test("nouveau clip : style et couleur des Paramètres", () => {
  const cues = [{ start: 10, end: 12, text: "un deux" }];
  const m = { start: 10, end: 40, hook: "" };
  assert.equal(clipFromMoment(m, "9:16", cues, "viral").subtitles?.style, "viral");
  const k = clipFromMoment(m, "9:16", cues, { style: "karaoke", highlight: "#A855F7" }).subtitles!;
  assert.deepEqual([k.style, k.highlight], ["karaoke", "#a855f7"]);
  assert.equal(clipFromMoment(m, "9:16", cues, { style: "karaoke", highlight: "#ff5a36" }).subtitles!.highlight, undefined, "orange par défaut : rien à garder");
});

test("préférences : l'ancien réglage karaoké oui/non est relu", async () => {
  const { readPreferences, PREFERENCES_KEY } = await import("../src/lib/preferences");
  const store = new Map<string, string>();
  (globalThis as { localStorage?: unknown }).localStorage = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => store.set(k, v),
  };
  try {
    assert.equal(readPreferences().subtitleStyle, "karaoke", "par défaut");
    store.set(PREFERENCES_KEY, JSON.stringify({ karaoke: false }));
    assert.equal(readPreferences().subtitleStyle, "classic");
    store.set(PREFERENCES_KEY, JSON.stringify({ karaoke: true }));
    assert.equal(readPreferences().subtitleStyle, "karaoke");
    store.set(PREFERENCES_KEY, JSON.stringify({ subtitleStyle: "viral", karaokeColor: "#22D3EE" }));
    assert.deepEqual([readPreferences().subtitleStyle, readPreferences().karaokeColor], ["viral", "#22d3ee"]);
    store.set(PREFERENCES_KEY, JSON.stringify({ subtitleStyle: "néon", karaokeColor: "rouge" }));
    assert.deepEqual([readPreferences().subtitleStyle, readPreferences().karaokeColor], ["karaoke", "#ff5a36"]);
  } finally {
    delete (globalThis as { localStorage?: unknown }).localStorage;
  }
});
