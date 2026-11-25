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
  const hook = { text: "Regardez bien", duration: 3 };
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
  assert.equal(needsCompositing({ ...clip, hook: { text: " ", duration: null } }), false);
  assert.equal(needsCompositing({ ...clip, hook: { text: "Hey", duration: null } }), true);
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
    hook: { text: "Il ne s'attendait pas à ça", duration: 4 },
    composition: { version: 1 as const, kind: "live-webcam" as const, auto: true, camFaceBottom: 0.6, segments: [seg(10, 20, "split"), seg(20, 30, "full")] },
  };
  const W = 1080;
  const H = 1920;
  const total = 220;

  // Sans écran partagé : position habituelle, inchangée.
  assert.equal(hookTop(total, W, H, null), H * 0.12);
  assert.equal(hookTop(total, 1920, 1080, null), 1080 * 0.08, "paysage");
  assert.equal(splitHookLayout({ ...clip, composition: undefined }, 12), null);
  assert.equal(splitHookLayout({ ...clip, composition: null }, 12), null);

  // Écran partagé : centrée sur la jonction (42 % de la hauteur), sous le visage.
  const layout = splitHookLayout(clip, 12)!;
  assert.equal(layout.weight, 1);
  assert.equal(layout.sep, 0.42);
  assert.ok(Math.abs(layout.faceBottom - 0.42 * 0.6) < 1e-9);
  const top = hookTop(total, W, H, layout);
  assert.ok(Math.abs(top + total / 2 - 0.42 * H) < 1e-6, "centrée sur la jonction");

  // Visage bas dans la webcam ou accroche très haute : l'accroche descend sous le visage.
  for (const faceBottom of [0, 0.5, 0.8, 1])
    for (const t of [80, 220, 400]) {
      const l = { weight: 1, sep: 0.42, faceBottom: 0.42 * faceBottom };
      assert.ok(hookTop(t, W, H, l) >= l.faceBottom * H + 0.02 * H - 1e-6, `visage ${faceBottom}, accroche ${t}px`);
    }

  // Après l'écran partagé : position habituelle tout de suite (changement de cadrage net, comme l'image).
  assert.equal(splitHookLayout(clip, 19.99)?.weight, 1);
  assert.equal(splitHookLayout(clip, 20.1), null);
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

// ---------- Accroche déplacée à la souris : position libre, repères, aimantation ----------

/** Contexte de dessin minimal : largeur d'un texte = nombre de caractères × 0,55 × taille de police. */
function measuringCtx() {
  const ctx = {
    font: "800 10px x",
    measureText(s: string) {
      const size = Number(/(\d+(?:\.\d+)?)px/.exec(ctx.font)?.[1] ?? 10);
      return { width: s.length * size * 0.55 };
    },
  };
  return ctx as unknown as CanvasRenderingContext2D;
}

const splitClip = () => ({
  ...createClip(10, 30, "9:16"),
  hook: { text: "Il ne s'attendait pas à ça", duration: null },
  composition: {
    version: 1 as const,
    kind: "live-webcam" as const,
    auto: true,
    camFaceBottom: 0.6,
    segments: [{ start: 10, end: 30, mode: "split" as const, main: { x: 0.3, y: 0, w: 0.55, h: 1 }, cam: { x: 0, y: 0.6, w: 0.27, h: 0.36 }, camShare: 0.42, reason: "" }],
  },
});

test("accroche automatique en écran partagé : son centre est exactement sur la jonction webcam / écran", async () => {
  const { hookRectAt } = await import("../src/lib/video/overlays");
  const r = hookRectAt(measuringCtx(), 1080, 1920, splitClip(), 12, "x")!;
  assert.ok(Math.abs(r.y + r.h / 2 - 0.42 * 1920) < 1e-6, `centre à ${r.y + r.h / 2} px`);
  assert.ok(Math.abs(r.x + r.w / 2 - 540) < 1e-6, "centrée horizontalement");
});

test("accroche à position libre : centrée sur le point choisi, toujours entière dans l'image", async () => {
  const { hookRectAt } = await import("../src/lib/video/overlays");
  const ctx = measuringCtx();
  const clip = splitClip();
  const at = (place: { x: number; y: number }) => hookRectAt(ctx, 1080, 1920, { ...clip, hook: { ...clip.hook, place } }, 12, "x")!;
  const r = at({ x: 0.4, y: 0.3 });
  assert.ok(Math.abs(r.x + r.w / 2 - 0.4 * 1080) < 1e-6 && Math.abs(r.y + r.h / 2 - 0.3 * 1920) < 1e-6);
  for (const place of [{ x: 0, y: 0 }, { x: 1, y: 1 }, { x: 0.02, y: 0.99 }]) {
    const b = at(place);
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1080 && b.y + b.h <= 1920, JSON.stringify(b));
  }
  // Même position relative à une autre taille d'image (aperçu ou export) : le rendu est proportionnel.
  const small = hookRectAt(ctx, 540, 960, { ...clip, hook: { ...clip.hook, place: { x: 0.4, y: 0.3 } } }, 12, "x")!;
  assert.ok(Math.abs(small.y * 2 - r.y) < 1e-6 && Math.abs(small.x * 2 - r.x) < 1e-6);
});

test("accroche automatique : garde sa place du début à la fin du clip, quels que soient les cadrages suivants", async () => {
  const { hookRectAt, hookSplitLayout } = await import("../src/lib/video/overlays");
  const { TIGHTEN_ENGINE } = await import("../src/lib/tighten");
  const ctx = measuringCtx();
  type Mode = "full" | "split" | "square" | "fit";
  const seg = (start: number, end: number, mode: Mode, cut = false) => ({
    start,
    end,
    mode,
    cut,
    main: { x: 0.3, y: 0, w: 0.55, h: 1 },
    ...(mode === "split" ? { cam: { x: 0, y: 0.6, w: 0.27, h: 0.36 }, camShare: 0.42 } : {}),
    reason: "",
  });
  const withSegments = (segments: ReturnType<typeof seg>[]) => {
    const clip = splitClip();
    return { ...clip, composition: { ...clip.composition, segments } } as ReturnType<typeof splitClip>;
  };
  const times = [10, 12, 15.05, 15.1, 15.2, 16, 20.1, 20.2, 22, 25.1, 29.9];
  const rects = (clip: ReturnType<typeof splitClip>) => times.map((t) => hookRectAt(ctx, 1080, 1920, clip, t, "x")!);
  const same = (list: { x: number; y: number }[], msg: string) =>
    list.forEach((r, k) => assert.ok(Math.abs(r.y - list[0].y) < 1e-9 && Math.abs(r.x - list[0].x) < 1e-9, `${msg} (t = ${times[k]})`));

  // Commence en écran partagé, puis plein écran, carré flouté, image entière : reste sur la jonction.
  const fromSplit = withSegments([seg(10, 15, "split"), seg(15, 20, "full"), seg(20, 25, "square", true), seg(25, 30, "fit")]);
  const a = rects(fromSplit);
  same(a, "commence en écran partagé");
  assert.ok(Math.abs(a[0].y + a[0].h / 2 - 0.42 * 1920) < 1e-6, "sur la jonction webcam / écran");

  // Commence en plein écran (plus de 3 s), puis écran partagé : reste en haut.
  const fromFull = withSegments([seg(10, 15, "full"), seg(15, 22, "split"), seg(22, 30, "split", true)]);
  const b = rects(fromFull);
  same(b, "commence en plein écran");
  assert.ok(Math.abs(b[0].y - 0.12 * 1920) < 1e-6, "position habituelle en haut");

  // Plein écran d'une seconde au début, puis écran partagé : sur la jonction (pas en haut, sur la webcam).
  const briefFull = withSegments([seg(10, 11.2, "full"), seg(11.2, 30, "split")]);
  const d = rects(briefFull);
  same(d, "plein écran bref au début");
  assert.ok(Math.abs(d[0].y + d[0].h / 2 - 0.42 * 1920) < 1e-6, "écran partagé surtout pendant la lecture : sur la jonction");

  // Accroche « 3 s » : même règle.
  const short = { ...fromSplit, hook: { ...fromSplit.hook, duration: 3 } };
  assert.equal(hookRectAt(ctx, 1080, 1920, short, 12.9, "x")!.y, a[0].y);

  // Début du clip retiré (silence) : la première image montrée décide, ici déjà en plein écran.
  const trimmed = { ...withSegments([seg(10, 10.5, "split"), seg(10.5, 30, "full")]), tighten: { enabled: true, cuts: [{ start: 10, end: 11, kind: "silence" as const }], engine: TIGHTEN_ENGINE, basis: "audio" as const } };
  assert.equal(hookSplitLayout(trimmed), null);
  const untrimmed = { ...trimmed, tighten: { ...trimmed.tighten, enabled: false } };
  assert.equal(hookSplitLayout(untrimmed), null, "sans coupe : 0,5 s d'écran partagé puis plein écran → en haut");
  assert.equal(hookSplitLayout({ ...untrimmed, hook: { ...untrimmed.hook, duration: 0.4 } })?.sep, 0.42, "accroche de 0,4 s : affichée sur l'écran partagé");

  // Sans montage : position habituelle.
  assert.equal(hookSplitLayout({ ...fromSplit, composition: undefined }), null);
});

test("repères : centre et marges ; en écran partagé, la jonction, juste sous la webcam et sous le visage ; au-dessus des sous-titres", async () => {
  const { hookGuides } = await import("../src/lib/video/overlays");
  const clip = splitClip();
  const g = hookGuides(clip, 12, 1080, 1920);
  assert.ok(g.x.some((x) => x.at === 540 && x.anchor === "center"));
  assert.ok(g.y.some((y) => y.at === 960 && y.anchor === "center"));
  const seam = 0.42 * 1920;
  assert.ok(g.y.some((y) => Math.abs(y.at - seam) < 1e-6 && y.anchor === "center" && y.label === "Jonction webcam / écran"));
  assert.ok(g.y.some((y) => Math.abs(y.at - seam) < 1e-6 && y.anchor === "start"));
  assert.ok(g.y.some((y) => y.label === "Sous le visage" && Math.abs(y.at - (0.42 * 0.6 + 0.02) * 1920) < 1e-6));
  // Hors écran partagé : pas de repère de jonction.
  const plain = hookGuides({ ...clip, composition: undefined }, 12, 1080, 1920);
  assert.ok(!plain.y.some((y) => y.label?.includes("webcam")));
  // Sous-titres présents : repère juste au-dessus.
  const subs = hookGuides({ ...clip, subtitles: { style: "classic" as const, cues: [{ start: 10, end: 12, text: "salut" }] } }, 12, 1080, 1920);
  const above = subs.y.find((y) => y.label === "Au-dessus des sous-titres")!;
  assert.ok(above.anchor === "end" && above.at < 0.7 * 1920);
});

test("aimantation : le repère le plus proche sous le seuil, sur chaque axe ; rien au-delà", async () => {
  const { snapHook } = await import("../src/lib/video/overlays");
  const guides = {
    x: [{ at: 540, anchor: "center" as const }],
    y: [{ at: 806.4, anchor: "center" as const, label: "Jonction webcam / écran" }, { at: 960, anchor: "center" as const }],
  };
  // Bloc de 600 × 200 dont le centre est à (543, 800) : recalé sur (540, 806,4).
  const s = snapHook({ x: 243, y: 700, w: 600, h: 200 }, guides, 12);
  assert.equal(s.dx, -3);
  assert.ok(Math.abs(s.dy - 6.4) < 1e-9);
  assert.equal(s.y?.label, "Jonction webcam / écran");
  // Trop loin : aucun recalage.
  const far = snapHook({ x: 100, y: 300, w: 600, h: 200 }, guides, 12);
  assert.deepEqual([far.dx, far.dy, far.x, far.y], [0, 0, null, null]);
  // Deux repères à portée : le plus proche gagne.
  const near = snapHook({ x: 240, y: 858, w: 600, h: 200 }, guides, 200);
  assert.equal(near.y?.at, 960);
});

test("position libre : refusée hors de l'image (données abîmées)", async () => {
  const { validateClip } = await import("../src/lib/edit-plan");
  const clip = splitClip();
  assert.deepEqual(validateClip({ ...clip, hook: { ...clip.hook, place: { x: 0.5, y: 0.42 } } }, 60), []);
  assert.ok(validateClip({ ...clip, hook: { ...clip.hook, place: { x: 2, y: 0.42 } } }, 60).length > 0);
});

// ---------- Sous-titres déplacés à la souris (même système que l'accroche) ----------

const subtitledClip = (place?: { x: number; y: number }) => ({
  ...splitClip(),
  subtitles: {
    style: "classic" as const,
    cues: [{ start: 10, end: 14, text: "Et là il me regarde droit dans les yeux" }],
    ...(place ? { place } : {}),
  },
});

test("sous-titres : position habituelle à 70 % ; position libre centrée sur le point choisi, toujours dans l'image", async () => {
  const { captionRectAt } = await import("../src/lib/video/overlays");
  const ctx = measuringCtx();
  const usual = captionRectAt(ctx, 1080, 1920, subtitledClip(), 11, "x")!;
  assert.ok(Math.abs(usual.y + usual.h / 2 - 0.7 * 1920) < 1e-6, `centre à ${usual.y + usual.h / 2}`);
  assert.ok(Math.abs(usual.x + usual.w / 2 - 540) < 1e-6);
  const moved = captionRectAt(ctx, 1080, 1920, subtitledClip({ x: 0.45, y: 0.5 }), 11, "x")!;
  assert.ok(Math.abs(moved.x + moved.w / 2 - 0.45 * 1080) < 1e-6 && Math.abs(moved.y + moved.h / 2 - 960) < 1e-6);
  for (const place of [{ x: 0, y: 0 }, { x: 1, y: 1 }]) {
    const b = captionRectAt(ctx, 1080, 1920, subtitledClip(place), 11, "x")!;
    assert.ok(b.x >= 0 && b.y >= 0 && b.x + b.w <= 1080 && b.y + b.h <= 1920, JSON.stringify(b));
  }
  assert.equal(captionRectAt(ctx, 1080, 1920, subtitledClip(), 20, "x"), null, "aucun sous-titre affiché : rien à déplacer");
});

test("repères des sous-titres : position habituelle, zone sûre, sous l'accroche, jonction ; l'accroche suit leur position", async () => {
  const { hookGuides, subtitleGuides } = await import("../src/lib/video/overlays");
  const clip = subtitledClip();
  const g = subtitleGuides(clip, 11, 1080, 1920, { y: 700, h: 150 });
  const label = (l: string) => g.y.find((y) => y.label === l);
  assert.equal(label("Position habituelle")?.at, 0.7 * 1920);
  assert.equal(label("Limite basse (interface)")?.anchor, "end");
  assert.ok(label("Sous l'accroche")!.at > 850 && label("Sous l'accroche")!.anchor === "start");
  assert.ok(Math.abs(label("Jonction webcam / écran")!.at - 0.42 * 1920) < 1e-6);
  assert.ok(!subtitleGuides(clip, 11, 1080, 1920, null).y.some((y) => y.label === "Sous l'accroche"), "sans accroche affichée");
  // Sous-titres remontés au centre : le repère « au-dessus des sous-titres » de l'accroche suit.
  const above = (c: ReturnType<typeof subtitledClip>) => hookGuides(c, 11, 1080, 1920).y.find((y) => y.label === "Au-dessus des sous-titres")!.at;
  assert.ok(above(subtitledClip({ x: 0.5, y: 0.5 })) < above(clip) - 300);
});

test("position des sous-titres : refusée hors de l'image (données abîmées)", async () => {
  const { validateClip } = await import("../src/lib/edit-plan");
  assert.deepEqual(validateClip(subtitledClip({ x: 0.5, y: 0.6 }), 60), []);
  assert.ok(validateClip(subtitledClip({ x: 1.4, y: 0.6 }), 60).some((e) => e.includes("sous-titres")));
});
