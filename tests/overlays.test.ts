import assert from "node:assert/strict";
import { test } from "node:test";
import { addKeyframe, createClip, framingAt, needsCompositing, removeKeyframe, setFramingAt } from "../src/lib/edit-plan";
import {
  activeCue,
  balancedLines,
  captionFrame,
  captionPages,
  cleanWords,
  hookOpacity,
  parseHook,
  wrapText,
} from "../src/lib/video/overlays";

const measure = (s: string) => s.length * 10;

test("coupe le texte en lignes qui tiennent dans la largeur", () => {
  assert.deepEqual(wrapText("Personne ne parle de ça", 120, measure), ["Personne ne", "parle de ça"]);
  assert.deepEqual(wrapText("   un   ", 120, measure), ["un"]);
  assert.deepEqual(wrapText("anticonstitutionnellement court", 100, measure), [
    "anticonstitutionnellement",
    "court",
  ]);
  assert.deepEqual(wrapText("", 100, measure), []);
});

test("lignes équilibrées : pas de mot seul sur la dernière ligne", () => {
  const words = "Personne ne vous dit ça".split(" ");
  assert.deepEqual(wrapText(words.join(" "), 200, measure), ["Personne ne vous dit", "ça"], "coupe simple");
  assert.deepEqual(
    balancedLines(words, 200, measure).map((l) => l.join(" ")),
    ["Personne ne", "vous dit ça"],
  );
  assert.deepEqual(balancedLines(["court"], 200, measure), [["court"]]);
});

test("accroche : visible dès la première image, fondu en fin d'affichage", () => {
  const hook = { text: "Regardez bien", position: "top" as const, duration: 3 };
  assert.equal(hookOpacity(hook, 10, 40, 10), 1, "première image");
  assert.equal(hookOpacity(hook, 10, 40, 12), 1);
  assert.ok(hookOpacity(hook, 10, 40, 12.9) < 1, "fondu");
  assert.equal(hookOpacity(hook, 10, 40, 13.5), 0, "terminée");
  assert.equal(hookOpacity({ ...hook, duration: null }, 10, 40, 39.9), 1, "tout le clip");
  assert.equal(hookOpacity({ ...hook, text: "  " }, 10, 40, 11), 0, "texte vide");
  assert.equal(hookOpacity(undefined, 10, 40, 11), 0);
});

test("sous-titre affiché à l'instant donné", () => {
  const subs = {
    style: "classic" as const,
    cues: [
      { start: 5, end: 7, text: "Bonjour" },
      { start: 7, end: 9, text: "à tous" },
    ],
  };
  assert.equal(activeCue(subs, 6)?.text, "Bonjour");
  assert.equal(activeCue(subs, 7)?.text, "à tous");
  assert.equal(activeCue(subs, 9), null);
  assert.equal(activeCue(undefined, 6), null);
});

test("cadrage animé : interpolation douce entre les points", () => {
  const f = { mode: "manual" as const, x: 0.5, y: 0.5, keyframes: [{ t: 10, x: 0, y: 0.5 }, { t: 20, x: 1, y: 0.5 }] };
  assert.deepEqual(framingAt(f, 5), { x: 0, y: 0.5 }, "avant le premier point");
  assert.deepEqual(framingAt(f, 25), { x: 1, y: 0.5 }, "après le dernier point");
  assert.equal(framingAt(f, 15).x, 0.5, "à mi-chemin");
  assert.ok(framingAt(f, 11).x < 0.1, "démarrage en douceur");
  assert.deepEqual(framingAt({ mode: "manual", x: 0.3, y: 0.7 }, 12), { x: 0.3, y: 0.7 }, "cadrage fixe");
});

test("cadrage animé : ajout, modification et retrait de points", () => {
  const fixed = { mode: "manual" as const, x: 0.2, y: 0.5 };
  const animated = addKeyframe(fixed, 10, 15);
  assert.deepEqual(animated.keyframes, [
    { t: 10, x: 0.2, y: 0.5 },
    { t: 15, x: 0.2, y: 0.5 },
  ]);

  const moved = setFramingAt(animated, 15.1, { x: 0.9, y: 0.5 });
  assert.equal(moved.keyframes?.length, 2, "point proche modifié, pas de doublon");
  assert.equal(moved.keyframes?.[1].x, 0.9);

  const added = setFramingAt(moved, 12, { x: 0.5, y: 0.4 });
  assert.deepEqual(added.keyframes?.map((k) => k.t), [10, 12, 15], "nouveau point inséré dans l'ordre");

  const back = removeKeyframe(removeKeyframe(added, 12), 15);
  assert.deepEqual(back, { mode: "manual", x: 0.2, y: 0.5 }, "un seul point restant : cadrage fixe");

  assert.deepEqual(setFramingAt(fixed, 30, { x: 2, y: -1 }), { mode: "manual", x: 1, y: 0 }, "fixe, borné");
});

test("rendu image par image seulement quand il est utile", () => {
  const clip = createClip(0, 10);
  assert.equal(needsCompositing(clip), false);
  assert.equal(needsCompositing({ ...clip, hook: { text: " ", position: "top", duration: null } }), false);
  assert.equal(needsCompositing({ ...clip, hook: { text: "Hey", position: "top", duration: null } }), true);
  assert.equal(needsCompositing({ ...clip, framing: addKeyframe(clip.framing, 0, 5) }), true);
});

test("karaoké : un mot allumé à la fois, sans trou pendant les pauses ; classique : rien d'allumé", async () => {
  const { karaokeStates } = await import("../src/lib/video/overlays");
  const words = [
    { start: 10, end: 10.4 },
    { start: 10.4, end: 10.8 },
    { start: 11.5, end: 12 }, // pause de 0,7 s avant ce mot
  ];
  assert.deepEqual(karaokeStates(words, 9.9), ["future", "future", "future"]);
  assert.deepEqual(karaokeStates(words, 10.1), ["active", "future", "future"]);
  assert.deepEqual(karaokeStates(words, 11.0), ["past", "active", "future"]); // pause : le mot reste allumé
  assert.deepEqual(karaokeStates(words, 11.6), ["past", "past", "active"]);
  assert.deepEqual(karaokeStates(words, null), ["plain", "plain", "plain"]);
});

const w = (text: string, start: number, end = start + 0.3) => ({ text, start, end });

test("mots nettoyés pour l'affichage", () => {
  const out = cleanWords([
    w("l'", 0),
    w("homme", 0.2),
    w("peut", 0.5),
    w("-être", 0.7),
    w("vraiment", 1),
    w("?", 1.3),
    w("♪", 1.5),
    w("«Bonjour»,", 2),
    w("c'est", 2.4),
    w("génial!!!", 2.8),
    w("jusqu'", 3.2),
    w("ici.", 3.4),
  ]);
  assert.deepEqual(
    out.map((x) => x.text),
    ["l’homme", "peut-être", "vraiment\u202f?", "Bonjour", "c’est", "génial!", "jusqu’ici"],
  );
  assert.equal(out[0].start, 0, "élision : début du premier morceau");
  assert.equal(out[0].end, 0.5, "élision : fin du second morceau");
  assert.equal(out[3].pause, true, "virgule retirée, pause notée");
  assert.equal(out[6].pause, true, "point retiré, pause notée");
});

test("nombres recollés : « 10 » « 000 » → « 10 000 »", () => {
  assert.deepEqual(
    cleanWords([w("10", 0), w("000", 0.2), w("euros", 0.4), w("2", 1), w("fois", 1.2)]).map((x) => x.text),
    ["10\u202f000", "euros", "2", "fois"],
  );
});

test("karaoké : pages de 3 mots au plus, qui s'enchaînent sans trou", () => {
  const cue = {
    start: 10,
    end: 13,
    text: "",
    words: [w("On", 10), w("a", 10.3), w("testé", 10.5), w("cette", 11), w("méthode", 11.4), w("pendant", 12), w("un", 12.4), w("mois", 12.6)],
  };
  const pages = captionPages(cue, "karaoke");
  assert.ok(pages.every((p) => p.words.length <= 3));
  assert.equal(pages[0].start, 10);
  assert.equal(pages[pages.length - 1].end, 13);
  for (let i = 1; i < pages.length; i++) assert.equal(pages[i].start, pages[i - 1].end, "pas de trou");
  assert.equal(captionPages(cue, "classic").length, 1, "classique : la phrase entière");
  const long = { ...cue, words: [...cue.words, w("entier", 12.8)] };
  assert.deepEqual(
    captionPages(long, "classic").map((p) => p.words.length),
    [5, 4],
    "classique trop long : deux pages équilibrées",
  );
});

test("karaoké : pas de dernière page d'un seul petit mot", () => {
  const cue = { start: 0, end: 2, text: "", words: [w("un", 0), w("deux", 0.4), w("trois", 0.8), w("quatre", 1.2)] };
  assert.deepEqual(
    captionPages(cue, "karaoke").map((p) => p.words.length),
    [2, 2],
  );
});

test("sous-titre : apparition, puis fondu après la fin de la parole", () => {
  const subs = {
    style: "classic" as const,
    cues: [
      { start: 5, end: 7, text: "Bonjour à tous", words: [w("Bonjour", 5), w("à", 5.5), w("tous", 6)] },
      { start: 9, end: 10, text: "Merci", words: [w("Merci", 9)] },
    ],
  };
  assert.equal(captionFrame(subs, 5)?.appear, 0, "début de l'apparition");
  assert.equal(captionFrame(subs, 5.5)?.appear, 1, "apparition terminée");
  assert.equal(captionFrame(subs, 6)?.alpha, 1);
  const fading = captionFrame(subs, 7.1);
  assert.ok(fading && fading.alpha > 0 && fading.alpha < 1, "fondu après la fin");
  assert.equal(captionFrame(subs, 7.5), null, "fondu terminé");
  assert.equal(captionFrame(undefined, 6), null);
});

test("sous-titre : pas de fondu si le suivant commence tout de suite", () => {
  const subs = {
    style: "classic" as const,
    cues: [
      { start: 0, end: 1, text: "Un", words: [w("Un", 0)] },
      { start: 1, end: 2, text: "Deux", words: [w("Deux", 1)] },
    ],
  };
  assert.equal(captionFrame(subs, 1.05)?.page.words[0].text, "Deux");
});

test("accroche : mots sans mise en valeur, anciens astérisques retirés", () => {
  assert.deepEqual(parseHook("Personne ne parle de *ça*"), ["Personne", "ne", "parle", "de", "ça"]);
  assert.deepEqual(parseHook("*Trois erreurs* à éviter"), ["Trois", "erreurs", "à", "éviter"]);
  assert.deepEqual(parseHook(" * "), []);
  assert.deepEqual(parseHook("   "), []);
});

// ---------- Accroche en écran partagé ----------

test("accroche en écran partagé : centrée sur la jonction, jamais sur le visage du streamer", async () => {
  const { hookTop, splitHookLayout } = await import("../src/lib/video/overlays");
  const seg = (start: number, end: number, mode: "full" | "split") => ({
    start,
    end,
    mode,
    main: { x: 0.4, y: 0, w: 0.5, h: 1 },
    ...(mode === "split" ? { cam: { x: 0.7, y: 0, w: 0.3, h: 0.35 }, camShare: 0.42 } : {}),
    reason: "",
  });
  const clip = {
    ...createClip(10, 30, "9:16"),
    hook: { text: "Il ne s'attendait pas à ça", position: "top" as const, duration: 4 },
    composition: { version: 1 as const, kind: "live-webcam" as const, auto: true, camFaceBottom: 0.6, segments: [seg(10, 20, "split"), seg(20, 30, "full")] },
  };
  const W = 1080;
  const H = 1920;
  const total = 220;

  // Sans écran partagé : position habituelle, inchangée.
  assert.equal(hookTop(total, W, H, "top", null), H * 0.12);
  assert.equal(hookTop(total, W, H, "center", null), (H - total) / 2);
  assert.equal(splitHookLayout({ ...clip, composition: undefined }, 12), null);
  assert.equal(splitHookLayout({ ...clip, composition: null }, 12), null);

  // Écran partagé : centrée sur la jonction (42 % de la hauteur), sous le visage.
  const layout = splitHookLayout(clip, 12)!;
  assert.equal(layout.weight, 1);
  assert.equal(layout.sep, 0.42);
  assert.ok(Math.abs(layout.faceBottom - 0.42 * 0.6) < 1e-9);
  const top = hookTop(total, W, H, "top", layout);
  assert.ok(Math.abs(top + total / 2 - 0.42 * H) < 1e-6, "centrée sur la jonction");
  for (const position of ["top", "center"] as const)
    assert.equal(hookTop(total, W, H, position, layout), top, "même place quel que soit le réglage");

  // Visage bas dans la webcam ou accroche très haute : l'accroche descend sous le visage.
  for (const faceBottom of [0, 0.5, 0.8, 1])
    for (const t of [80, 220, 400]) {
      const l = { weight: 1, sep: 0.42, faceBottom: 0.42 * faceBottom };
      assert.ok(hookTop(t, W, H, "top", l) >= l.faceBottom * H + 0.02 * H - 1e-6, `visage ${faceBottom}, accroche ${t}px`);
    }

  // Après l'écran partagé : retour en douceur à la position habituelle, puis position habituelle.
  const leaving = splitHookLayout(clip, 20.1)!;
  assert.ok(leaving.weight > 0 && leaving.weight < 1, "fondu de sortie, comme l'image");
  assert.equal(splitHookLayout(clip, 21), null);

  // Montage ancien (bas du visage non mesuré) : hypothèse prudente.
  const old = splitHookLayout({ ...clip, composition: { ...clip.composition, camFaceBottom: undefined } }, 12)!;
  assert.ok(Math.abs(old.faceBottom - 0.42 * 0.8) < 1e-9);
});

test("montage automatique à (re)calculer : jamais calculé, ou bornes changées ; jamais le choix manuel", async () => {
  const { needsAutoMontage, MONTAGE_ENGINE } = await import("../src/lib/edit-plan");
  const base = createClip(10, 20, "9:16");
  const comp = (auto: boolean, start = 10, end = 20) => ({
    version: 1 as const,
    kind: "live-webcam" as const,
    auto,
    engine: MONTAGE_ENGINE,
    segments: [{ start, end, mode: "split" as const, main: { x: 0, y: 0, w: 1, h: 1 }, reason: "" }],
  });
  assert.equal(needsAutoMontage(base), true, "jamais calculé");
  assert.equal(needsAutoMontage({ ...base, composition: null }), false, "recadrage simple choisi");
  assert.equal(needsAutoMontage({ ...base, composition: comp(true) }), false, "à jour");
  assert.equal(needsAutoMontage({ ...base, composition: comp(true, 10, 25) }), true, "clip raccourci");
  assert.equal(needsAutoMontage({ ...base, composition: comp(false, 10, 25) }), false, "modifié à la main : gardé");
});
