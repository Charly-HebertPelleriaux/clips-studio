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

test("lignes et pages : pas de coupure juste après un mot-outil", () => {
  assert.deepEqual(wrapText("Elle a perdu en une nuit", 160, measure), ["Elle a perdu", "en une nuit"]);
  const words = "je vais à la plage demain".split(" ").map((text, i) => ({ text, start: i * 0.4, end: i * 0.4 + 0.35 }));
  const pages = captionPages({ start: 0, end: 2.4, text: "", words }, "karaoke").map((p) => p.words.map((w) => w.text).join(" "));
  assert.deepEqual(pages, ["je vais", "à la plage", "demain"]);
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

test("écran partagé affiché à un instant (repères) : jonction et bas du visage du streamer", async () => {
  const { splitHookLayout } = await import("../src/lib/video/overlays");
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
  assert.equal(splitHookLayout({ ...clip, composition: undefined }, 12), null);
  assert.equal(splitHookLayout({ ...clip, composition: null }, 12), null);

  // Écran partagé : jonction à 42 % de la hauteur, bas du visage dans la webcam.
  const layout = splitHookLayout(clip, 12)!;
  assert.equal(layout.weight, 1);
  assert.equal(layout.sep, 0.42);
  assert.ok(Math.abs(layout.faceBottom - 0.42 * 0.6) < 1e-9);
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

type HookMode = "full" | "split" | "square" | "fit" | "duo";
const hookSeg = (start: number, end: number, mode: HookMode, extra: Record<string, unknown> = {}) => ({
  start,
  end,
  mode,
  main: { x: 0.3, y: 0, w: 0.55, h: 1 },
  ...(mode === "split" ? { cam: { x: 0, y: 0.6, w: 0.27, h: 0.36 }, camShare: 0.42 } : {}),
  reason: "",
  ...extra,
});
const withSegments = (segments: ReturnType<typeof hookSeg>[], extra: Record<string, unknown> = {}) => {
  const clip = splitClip();
  return { ...clip, composition: { ...clip.composition, segments }, ...extra } as ReturnType<typeof splitClip>;
};
/** Bloc de l'accroche automatique, en fractions de l'image 1080 × 1920. */
const autoHook = async (clip: ReturnType<typeof splitClip>, t = 12) => {
  const { hookRectAt } = await import("../src/lib/video/overlays");
  const r = hookRectAt(measuringCtx(), 1080, 1920, clip, t, "x")!;
  return { x: r.x / 1080, top: r.y / 1920, bottom: (r.y + r.h) / 1920, h: r.h / 1920 };
};
const LONG_HOOK = "Personne ne s'attendait à ce qui allait se passer juste après dans cette partie 😱";

test("accroche automatique : même place pendant tout l'affichage, quels que soient les cadrages", async () => {
  const { TIGHTEN_ENGINE } = await import("../src/lib/tighten");
  const clip = withSegments([hookSeg(10, 15, "split"), hookSeg(15, 20, "full"), hookSeg(20, 25, "square", { cut: true }), hookSeg(25, 30, "fit")]);
  const first = await autoHook(clip, 10);
  for (const t of [12, 15.1, 20.2, 25.1, 29.9]) assert.deepEqual(await autoHook(clip, t), first, `t = ${t}`);
  // Clip très coupé (silences retirés) : toujours entière dans l'image, même place.
  const cut = { ...clip, tighten: { enabled: true, cuts: [{ start: 10, end: 14, kind: "silence" as const }], engine: TIGHTEN_ENGINE, basis: "audio" as const } };
  const a = await autoHook(cut, 14.5);
  assert.deepEqual(await autoHook(cut, 28), a);
  assert.ok(a.top >= 0 && a.bottom <= 1);
});

test("accroche automatique : analyse TOUT le clip (un début en plein écran ne la laisse pas en haut, sur le streamer)", async () => {
  const seam = 0.42;
  const faceBottom = 0.42 * 0.6 + 0.02;
  // 5 s de plein écran puis 15 s de Gameplay : sur la jonction, sous le visage du streamer.
  const r = await autoHook(withSegments([hookSeg(10, 15, "full"), hookSeg(15, 30, "split")]));
  assert.ok(Math.abs((r.top + r.bottom) / 2 - seam) < 1e-6, JSON.stringify(r));
  assert.ok(r.top >= faceBottom - 1e-6);
  // Tout en plein écran, sujet au centre : position habituelle en haut.
  const full = await autoHook(withSegments([hookSeg(10, 30, "full")]));
  assert.ok(Math.abs(full.top - 0.12) < 1e-6, JSON.stringify(full));
  // Sans montage : position habituelle aussi.
  assert.ok(Math.abs((await autoHook({ ...splitClip(), composition: null } as never)).top - 0.12) < 1e-6);
});

test("accroche automatique en Gameplay : jamais sur le visage du streamer, même longue ; plus petite si elle ne tient pas", async () => {
  const normal = await autoHook({ ...splitClip(), hook: { text: LONG_HOOK, duration: null } } as never);
  for (const inCam of [0.6, 0.8, 0.95]) {
    const clip = withSegments([hookSeg(10, 30, "split")], { hook: { text: LONG_HOOK, duration: null } });
    const r = await autoHook({ ...clip, composition: { ...clip.composition, camFaceBottom: inCam } });
    assert.ok(r.top >= 0.42 * inCam + 0.02 - 0.005, `visage à ${inCam} : ${JSON.stringify(r)}`);
    // Toujours SUR la jonction : le bloc touche le trait (centré dessus, ou posé juste dessous).
    assert.ok(r.top <= 0.42 + 0.02 + 1e-6 && r.bottom >= 0.42 - 0.02 - 1e-6, `jonction, visage à ${inCam} : ${JSON.stringify(r)}`);
  }
  // Visage très bas dans la webcam : le texte rapetisse plutôt que de couvrir le jeu.
  const low = withSegments([hookSeg(10, 30, "split")], { hook: { text: LONG_HOOK, duration: null } });
  const small = await autoHook({ ...low, composition: { ...low.composition, camFaceBottom: 0.95 } });
  assert.ok(small.h <= normal.h + 1e-9, JSON.stringify({ small, normal }));
});

test("accroche automatique en Screen Share : sur SA jonction (webcam plus haute) ; Gameplay et Screen Share mêlés : touche les deux traits, ou rien", async () => {
  const screen = (start: number, end: number) => ({ ...hookSeg(start, end, "split"), mode: "screen" as const, camShare: 0.45 });
  const s = await autoHook(withSegments([screen(10, 30)] as never));
  assert.ok(Math.abs((s.top + s.bottom) / 2 - 0.45) < 1e-6, JSON.stringify(s));
  const { hookRectAt } = await import("../src/lib/video/overlays");
  const mixed = withSegments([hookSeg(10, 20, "split"), screen(20, 30)] as never);
  const r = hookRectAt(measuringCtx(), 1080, 1920, mixed, 12, "x");
  if (r) {
    const [top, bottom] = [r.y / 1920, (r.y + r.h) / 1920];
    assert.ok(top <= 0.42 + 0.02 && bottom >= 0.45 - 0.02, JSON.stringify({ top, bottom }));
  }
});

test("pas d'accroche automatique quand aucune place fixe ne convient : cadrages qui changent sans cesse, sous-titres sur la jonction", async () => {
  const { hookRectAt, hiddenAutoHook, drawOverlays } = await import("../src/lib/video/overlays");
  const ctx = measuringCtx();
  // Gameplay et plein écran en alternance, visage du plein écran à la hauteur de la jonction.
  const face = { persons: [{ cx: 0.575, cy: 0.42, w: 0.1, h: 0.16, presence: 1 }] };
  const segments = [10, 12, 14, 16, 18, 20, 22, 24, 26, 28].map((s, i) => (i % 2 ? hookSeg(s, s + 2, "full", face) : hookSeg(s, s + 2, "split")));
  const shaky = withSegments(segments);
  for (const t of [10, 13, 20, 29]) assert.equal(hookRectAt(ctx, 1080, 1920, shaky, t, "x"), null, `t = ${t}`);
  const hidden = hiddenAutoHook(ctx, 1080, 1920, shaky, "x");
  assert.ok(hidden && hidden.place.x === 0.5 && hidden.place.y > 0 && hidden.place.y < 1);
  // Rien n'est dessiné (aperçu et export partagent drawOverlays).
  let drawn = 0;
  const draw = Object.assign(ctx, { save() {}, restore() {}, beginPath() {}, fill() { drawn++; }, fillText() { drawn++; }, moveTo() {}, arcTo() {}, closePath() {} });
  drawOverlays(draw, 1080, 1920, shaky, 12, "x");
  assert.equal(drawn, 0);
  // Placée à la main (« Afficher quand même ») : affichée, à cette place, tout le clip.
  const placed = { ...shaky, hook: { ...shaky.hook, place: hidden!.place } };
  assert.ok(hookRectAt(ctx, 1080, 1920, placed, 13, "x"));
  assert.equal(hiddenAutoHook(ctx, 1080, 1920, placed, "x"), null);
  // Sous-titres placés sur la jonction en Gameplay : jamais d'accroche par-dessus.
  const subtitles = { style: "karaoke" as const, place: { x: 0.5, y: 0.42 }, cues: [{ start: 10, end: 30, text: "salut" }] };
  assert.equal(hookRectAt(ctx, 1080, 1920, withSegments([hookSeg(10, 30, "split")], { subtitles }), 12, "x"), null);
  // Clip stable : rien de masqué.
  assert.equal(hiddenAutoHook(ctx, 1080, 1920, splitClip(), "x"), null);
});

test("accroche automatique : évite le visage en plein écran, le centre des B-Roll ; sur le trait en duo", async () => {
  const overlaps = (r: { top: number; bottom: number }, top: number, bottom: number) => r.bottom > top + 1e-6 && r.top < bottom - 1e-6;
  // Visage haut dans le cadre (tête de 0,068 à 0,264 de la hauteur) : l'accroche passe dessous.
  const face = await autoHook(withSegments([hookSeg(10, 30, "full", { persons: [{ cx: 0.575, cy: 0.18, w: 0.08, h: 0.14, presence: 1 }] })]));
  assert.ok(!overlaps(face, 0.18 - 0.8 * 0.14, 0.18 + 0.6 * 0.14), JSON.stringify(face));
  // Sous-titres à leur place habituelle (70 %) : l'accroche ne les couvre pas.
  const subtitles = { style: "karaoke" as const, cues: [{ start: 10, end: 30, text: "salut" }] };
  const subs = await autoHook(withSegments([hookSeg(10, 30, "split")], { subtitles }));
  const capHalf = (1080 * 0.084 * 1.22) / 2 / 1920;
  assert.ok(!overlaps(subs, 0.7 - capHalf, 0.7 + capHalf), JSON.stringify(subs));
  // B-Roll sur presque tout le clip : l'accroche ne remonte pas sur le visage du streamer du début.
  const broll = { status: "ready", slots: [{ id: "b", start: 12, end: 28, query: "", why: "", choice: { id: "m" }, alternatives: [] }] };
  const b = await autoHook(withSegments([hookSeg(10, 30, "split")], { broll }));
  assert.ok(b.top >= 0.42 * 0.6 + 0.02 - 1e-6, JSON.stringify(b));
  // Duo : sur le trait du milieu, entre les deux personnes.
  const people = [{ x: 0, y: 0, w: 0.5, h: 0.5 }, { x: 0.5, y: 0, w: 0.5, h: 0.5 }];
  const duo = await autoHook(withSegments([hookSeg(10, 30, "duo", { people })]));
  assert.ok(Math.abs((duo.top + duo.bottom) / 2 - 0.5) < 1e-6, JSON.stringify(duo));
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
