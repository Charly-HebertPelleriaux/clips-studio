import assert from "node:assert/strict";
import { test } from "node:test";
import type { FaceBox } from "../src/lib/ai/faces";
import type { Composition, Rect } from "../src/lib/edit-plan";
import { analyze, findWebcam, GRID_COLS, GRID_ROWS, type Observation } from "../src/lib/montage/analyze";
import { decide, MONTAGE, readability, trackPoints } from "../src/lib/montage/decide";
import { fitAspect, headIn, insideAspect, largestWindow,mainRectAt, moveSegmentBoundary, segmentIndexAt, trackCenter } from "../src/lib/montage/geometry";
import type { Loudness } from "../src/lib/video/loudness";

const face = (cx: number, cy: number, h: number, ratio = 1080 / 1920): FaceBox => ({ cx, cy, h, w: h * ratio, score: 0.9 });

/** Mouvement : forte activité dans la zone [x0, x1] × [y0, y1], faible ailleurs. */
function motionIn(x0: number, x1: number, y0 = 0, y1 = 1, strong = 0.08, weak = 0.002): number[] {
  const out: number[] = [];
  for (let r = 0; r < GRID_ROWS; r++)
    for (let c = 0; c < GRID_COLS; c++) {
      const cx = (c + 0.5) / GRID_COLS;
      const cy = (r + 0.5) / GRID_ROWS;
      out.push(cx >= x0 && cx <= x1 && cy >= y0 && cy <= y1 ? strong : weak);
    }
  return out;
}

/** Observations à 3 images/s sur [0, duration[. */
function observe(duration: number, at: (t: number, i: number) => Partial<Observation>): Observation[] {
  const out: Observation[] = [];
  for (let i = 0, t = 0; t < duration; i++, t = i / 3) out.push({ t, faces: [], motion: motionIn(0, 0, 0, 0, 0, 0), diff: 0.02, ...at(t, i) });
  return out;
}

/** Volume : voix normale (-26 dB), pics aux instants donnés (-12 dB). */
function voice(duration: number, peaks: [number, number][] = []): Loudness {
  const db: number[] = [];
  for (let t = 0; t < duration; t += 0.5) db.push(peaks.some(([a, b]) => t >= a && t < b) ? -12 : -26);
  return { step: 0.5, db };
}

function checkTimeline(c: Composition, start: number, end: number) {
  assert.equal(c.segments[0].start, start, "commence au début du clip");
  assert.equal(c.segments.at(-1)!.end, end, "finit à la fin du clip");
  for (let i = 1; i < c.segments.length; i++) {
    assert.equal(c.segments[i].start, c.segments[i - 1].end, "plans contigus");
    const a = c.segments[i - 1];
    const b = c.segments[i];
    assert.ok(a.mode !== b.mode || a.scene !== b.scene, "deux plans voisins diffèrent (cadrage ou scène)");
  }
  for (const s of c.segments) {
    if (c.segments.length > 1) assert.ok(s.end - s.start >= MONTAGE.minSegment - 1e-6, `plan de ${(s.end - s.start).toFixed(2)} s trop court`);
    for (const r of [s.main, s.cam].filter(Boolean)) {
      assert.ok(r!.x >= -1e-9 && r!.y >= -1e-9 && r!.x + r!.w <= 1 + 1e-9 && r!.y + r!.h <= 1 + 1e-9, "cadre dans l'image");
    }
  }
}

// ---------- 1. Live avec webcam et jeu ----------
test("live webcam + jeu, une seule scène : webcam repérée, écran partagé du début à la fin (même pendant une réaction)", () => {
  const cam = face(0.1, 0.84, 0.09);
  const obs = observe(30, () => ({ faces: [cam], motion: motionIn(0.25, 1, 0, 0.75) }));
  const traits = analyze(obs, 1920, 1080, voice(30, [[14, 17]]));
  assert.equal(traits.kind, "live-webcam");
  assert.equal(traits.scenes.length, 1, "aucun changement de scène");
  const c0 = traits.cam!;
  assert.ok(c0.x <= 0.1 && c0.x + c0.w >= 0.1 && c0.y <= 0.84 - 0.045 && c0.y + c0.h >= 0.84 + 0.045, "le cadre contient le visage");
  assert.ok(c0.h <= 0.09 * 2.7 && Math.abs((c0.w * 1920) / (c0.h * 1080) - 4 / 3) < 0.01, "cadre serré (tête et épaules, 4:3) : il ne déborde pas sur le jeu");
  const { composition: c } = decide(traits, 0, 30);
  checkTimeline(c, 0, 30);
  // Une scène = un plan, un cadrage : pas de gros plan au milieu d'une scène.
  assert.deepEqual(c.segments.map((s) => s.mode), ["split"]);
  const split = c.segments[0];
  assert.equal(split.scene, "overlay");
  assert.equal(split.reason, "Webcam visible : webcam en haut, jeu en bas");
  assert.ok(split.cam && split.camShare, "zone webcam et proportion");
  assert.ok(split.main.x >= c0.x + c0.w - 1e-9, "le cadre du jeu évite l'incrustation (pas de streamer en double)");
});

test("live : webcam haute dont la bande Gameplay coupe la tête du streamer → Screen Share (streamer en haut)", () => {
  const obs = observe(30, () => ({ faces: [face(0.1, 0.84, 0.09)], motion: motionIn(0.25, 1, 0, 0.75) }));
  const base = analyze(obs, 1920, 1080, voice(30));
  const tall = { x: 0.02, y: 0.3, w: 0.2, h: 0.6 };
  const withFace = (h: number) => ({
    ...base,
    cam: tall,
    moments: base.moments.map((m) => ({ ...m, cam: tall, subject: face(0.12, 0.45, h) })),
  });
  // Tête plus haute que la bande du Gameplay : il la coupe, Screen Share la montre entière.
  const cut = decide(withFace(0.2), 0, 30).composition;
  assert.deepEqual(cut.segments.map((s) => s.mode), ["screen"]);
  // Tête normale : le Gameplay, rogné autour d'elle, la montre entière ; il reste choisi.
  const whole = decide(withFace(0.09), 0, 30).composition;
  assert.deepEqual(whole.segments.map((s) => s.mode), ["split"]);
  const shown = whole.segments[0].cam!;
  assert.ok(shown.y <= 0.45 - 0.09 * 0.8 && shown.y + shown.h >= 0.45 + 0.09 * 0.6, `tête entière dans la webcam montrée : ${JSON.stringify(shown)}`);
});

test("webcam plus haute que large, visage en haut : rognée autour de la tête, pas au centre (test-live.mp4)", () => {
  const webcam = { x: 0.7455, y: 0.025, w: 0.159, h: 0.36 };
  const head = headIn(webcam, { cx: 0.885, cy: 0.16, h: 0.12 });
  const r = insideAspect(webcam, 1080 / 672, 640, 360, head);
  assert.ok(r.y <= 0.1 && r.y + r.h >= 0.22, `visage entier (0,10 à 0,22) : ${JSON.stringify(r)}`);
  assert.ok(r.y >= webcam.y - 1e-9 && r.y + r.h <= webcam.y + webcam.h + 1e-9 && r.x >= webcam.x - 1e-9 && r.x + r.w <= webcam.x + webcam.w + 1e-9, "dans l'incrustation");
  // Visage hors de la webcam (personnage du jeu) : ignoré, rognage centré.
  assert.equal(headIn(webcam, { cx: 0.3, cy: 0.5, h: 0.1 }), null);
});

// ---------- 2. Live sans webcam ----------
test("live sans webcam (écran, jeu) : pas d'écran partagé, image large", () => {
  const obs = observe(20, (t) => ({ motion: motionIn(0, 1, 0, 1, 0.06) }));
  const traits = analyze(obs, 1920, 1080);
  assert.equal(traits.kind, "screen");
  const { composition: c } = decide(traits, 0, 20);
  checkTimeline(c, 0, 20);
  assert.ok(c.segments.every((s) => s.mode !== "split"));
  assert.ok(c.segments.every((s) => s.mode === "fit" || s.mode === "square"), c.segments.map((s) => s.mode).join(","));
});

// ---------- 3. Podcast à deux ----------
test("podcast à deux : les deux intervenants restent à l'image", () => {
  const obs = observe(20, () => ({ faces: [face(0.33, 0.42, 0.24), face(0.67, 0.44, 0.23)], motion: motionIn(0.2, 0.8, 0.2, 0.7, 0.02) }));
  const traits = analyze(obs, 1920, 1080);
  assert.equal(traits.kind, "podcast");
  const { composition: c, steps } = decide(traits, 0, 20);
  checkTimeline(c, 0, 20);
  for (const s of steps) assert.ok((s.scores[s.chosen]?.visible ?? 0) > 0.9, `${s.chosen} garde les deux visages`);
});

// ---------- 4. Interview ----------
test("interview (un visage) : plein écran qui suit le visage sans trembler", () => {
  const obs = observe(20, (t) => ({
    faces: [face(t < 10 ? 0.45 : 0.62, 0.4, 0.3)], // la personne se décale à 10 s
    motion: motionIn(0.35, 0.75, 0.2, 0.7, 0.03),
  }));
  const traits = analyze(obs, 1920, 1080);
  assert.equal(traits.kind, "interview");
  const { composition: c } = decide(traits, 0, 20);
  checkTimeline(c, 0, 20);
  assert.equal(c.segments.length, 1, "un seul plan");
  assert.equal(c.segments[0].mode, "full");
  const before = mainRectAt(c.segments[0], 5);
  const after = mainRectAt(c.segments[0], 15);
  assert.ok(after.x > before.x, "le cadre suit la personne");
  const x = (t: number) => mainRectAt(c.segments[0], t).x;
  assert.equal(x(2), x(8), "pas de tremblement tant qu'elle ne bouge pas");
});

// ---------- 5. Vidéo classique 16:9 ----------
test("vidéo classique : changements de composition sur les changements de plan", () => {
  // 0–8 s : plan large sans visage (action sur toute la largeur) ; 8–16 s : visage en gros plan.
  const obs = observe(16, (t, i) => ({
    faces: t >= 8 ? [face(0.5, 0.4, 0.32)] : [],
    motion: t >= 8 ? motionIn(0.35, 0.65, 0.1, 0.7, 0.03) : motionIn(0, 1, 0.2, 0.9, 0.05),
    diff: Math.abs(t - 8) < 0.2 ? 0.6 : 0.02,
  }));
  const traits = analyze(obs, 1920, 1080);
  const { composition: c } = decide(traits, 0, 16);
  checkTimeline(c, 0, 16);
  assert.ok(c.segments.length >= 2, c.segments.map((s) => s.mode).join(","));
  assert.ok(Math.abs(c.segments[1].start - 8) <= 0.5, `changement au plan (${c.segments[1].start})`);
  assert.equal(c.segments.at(-1)!.mode, "full", "gros plan sur le visage");
});

// ---------- 6. Vidéo verticale ----------
test("vidéo déjà verticale : un seul plan plein écran, image entière", () => {
  const obs = observe(12, () => ({ faces: [face(0.5, 0.35, 0.18, 1920 / 1080)], motion: motionIn(0.2, 0.8, 0.1, 0.6, 0.03) }));
  const traits = analyze(obs, 1080, 1920);
  assert.equal(traits.kind, "vertical");
  const { composition: c } = decide(traits, 0, 12);
  assert.equal(c.segments.length, 1);
  assert.equal(c.segments[0].mode, "full");
  assert.ok(c.segments[0].main.w > 0.99 && c.segments[0].main.h > 0.99, "rien n'est coupé");
});

// ---------- Outils ----------
test("webcam : ignorée si le visage bouge ou est au centre", () => {
  const moving = observe(10, (t) => ({ faces: [face(0.1 + t * 0.05, 0.84, 0.09)] }));
  assert.equal(findWebcam(moving, 1920, 1080), null);
  const centered = observe(10, () => ({ faces: [face(0.5, 0.5, 0.09)] }));
  assert.equal(findWebcam(centered, 1920, 1080), null);
});

test("cadre au bon format autour d'une zone, sans sortir de l'image", () => {
  const r = fitAspect({ x: 0, y: 0.8, w: 0.1, h: 0.2 }, 1080 / 806, 1920, 1080);
  assert.ok(Math.abs(r.width / r.height - 1080 / 806) < 1e-6);
  assert.ok(r.left >= 0 && r.top >= 0 && r.left + r.width <= 1920 + 1e-6 && r.top + r.height <= 1080 + 1e-6);
  const big = fitAspect({ x: 0, y: 0, w: 1, h: 1 }, 9 / 16, 1920, 1080);
  assert.ok(Math.abs(big.height - 1080) < 1e-6, "réduit pour tenir dans l'image");
  assert.deepEqual(largestWindow(9 / 16, 1920, 1080), { w: 0.31640625, h: 1 });
});

test("lisibilité : ni trop réduit ni trop agrandi ; une 4K réduite reste lisible", () => {
  assert.equal(readability(0.5), 0.5, "contenu deux fois plus petit qu'en 1080p");
  assert.equal(readability(1.5), 1);
  assert.ok(readability(4) < 0.5, "pixels agrandis 4 fois : flou");
  assert.equal(readability(1, 0.5), 1, "4K réduite de moitié : contenu à taille normale, aucun flou");
});

test("suivi : zone morte, glissement doux, coupe nette sur un changement de plan", () => {
  const centers = [0, 0.5, 1, 1.5, 2, 2.5, 3].map((t) => ({ t, x: t < 1.5 ? 0.3 : 0.7, y: 0.5, cut: false }));
  const pts = trackPoints(centers);
  assert.ok(pts.length >= 3);
  const seg = { start: 0, end: 4, mode: "full" as const, main: { x: 0, y: 0, w: 0.3, h: 1 }, track: pts, reason: "" };
  assert.ok(trackCenter(seg, 0).x < 0.35 && trackCenter(seg, 4).x > 0.65);
  const cut = trackPoints(centers.map((c) => ({ ...c, cut: c.t === 1.5 })));
  const jump = cut.findIndex((p, i) => i > 0 && p.x > 0.6);
  assert.ok(cut[jump].t - cut[jump - 1].t < 0.05, "coupe quasi instantanée");
});

test("segment affiché à un instant", () => {
  const c: Composition = {
    version: 1,
    kind: "classic",
    auto: true,
    segments: [
      { start: 0, end: 5, mode: "fit", main: { x: 0, y: 0, w: 1, h: 1 }, reason: "" },
      { start: 5, end: 9, mode: "full", main: { x: 0.3, y: 0, w: 0.3, h: 1 }, reason: "" },
    ],
  };
  assert.equal(segmentIndexAt(c, -1), 0);
  assert.equal(segmentIndexAt(c, 4.9), 0);
  assert.equal(segmentIndexAt(c, 5), 1);
  assert.equal(segmentIndexAt(c, 20), 1);
});

test("changer la composition d'un plan à la main : même centre, bon format", async () => {
  const { retarget, camOf } = await import("../src/lib/montage/geometry");
  const seg = { start: 0, end: 5, mode: "fit" as const, main: { x: 0, y: 0, w: 1, h: 1 }, reason: "" };
  const full = retarget({ ...seg, mode: "square", main: { x: 0.3, y: 0, w: 0.5625, h: 1 } }, "full", 1920, 1080, null);
  assert.equal(full.mode, "full");
  assert.ok(Math.abs(full.main.w - 0.31640625) < 1e-9 && full.main.h === 1);
  assert.ok(Math.abs(full.main.x + full.main.w / 2 - 0.58125) < 1e-6, "même centre");
  assert.equal(full.reason, "Choisi à la main");
  assert.deepEqual(retarget(seg, "split", 1920, 1080, null), seg, "pas de webcam : écran partagé impossible");
  const cam = { x: 0, y: 0.7, w: 0.25, h: 0.3 };
  const split = retarget(seg, "split", 1920, 1080, cam);
  assert.equal(split.mode, "split");
  // Moteur 17 : la webcam montrée est rognée DANS la webcam, au format de sa case (jamais élargie).
  const c = split.cam!;
  assert.ok(c.x >= cam.x - 1e-9 && c.y >= cam.y - 1e-9 && c.x + c.w <= cam.x + cam.w + 1e-9 && c.y + c.h <= cam.y + cam.h + 1e-9, JSON.stringify(c));
  assert.ok(Math.abs((c.w * 1920) / (c.h * 1080) - 1080 / (1920 * split.camShare!)) < 1e-6, "format de la case");
  assert.equal(camOf({ version: 1, kind: "live-webcam", auto: false, segments: [seg, split] }), split.cam);
});

test("écran avec textes fixes et petit objet qui bouge : pas de plein écran qui coupe les textes", () => {
  // Détails (textes, cadres) répartis sur toute l'image ; seul un petit objet bouge à droite.
  const detail = motionIn(0, 1, 0, 1, 0.05);
  const obs = observe(20, (t) => ({ motion: motionIn(0.7, 0.85, 0.4, 0.6, 0.1, 0), detail }));
  const traits = analyze(obs, 1920, 1080);
  const { composition: c, steps } = decide(traits, 0, 20);
  checkTimeline(c, 0, 20);
  assert.ok(c.segments.every((s) => s.mode !== "full"), c.segments.map((s) => s.mode).join(","));
  assert.ok(steps.every((s) => (s.scores.full?.safe ?? 1) < 0.7), "le plein écran couperait l'essentiel");
});

test("détails mesurés : contours et textes, même immobiles", async () => {
  const { detailOf, motionBetween } = await import("../src/lib/montage/observe");
  const flat = new Float32Array(64 * 48).fill(0.5);
  assert.ok(detailOf(flat).every((v) => v === 0), "image uniforme : aucun détail");
  const striped = flat.map((_, i) => ((i % 64) % 2 ? 1 : 0));
  assert.ok(detailOf(striped).every((v) => v > 0.5), "rayures : beaucoup de détails");
  assert.equal(motionBetween(flat, flat).diff, 0, "rien ne bouge");
});

/**
 * Live synthétique en 160 × 90 : jeu qui bouge partout (bruit aléatoire), webcam fixe avec un
 * liseré blanc, de la colonne 4 à 49 et de la ligne 54 à 87, personne qui se déplace dedans.
 * `stillSky` : autour de la webcam (colonnes 0 à 79), décor de jeu immobile (ciel uni).
 */
async function syntheticLive(border = true, stillSky = false) {
  const { EdgeAccumulator } = await import("../src/lib/montage/observe");
  const W = 160;
  const H = 90;
  const cam = { c0: 4, c1: 49, r0: 54, r1: 87 };
  let seed = 7;
  const rand = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const acc = new EdgeAccumulator(W, H);
  const obs: Observation[] = [];
  for (let i = 0; i < 45; i++) {
    // La personne se penche à gauche et à droite et bouge un peu la tête.
    const px = 22 + 6 * Math.sin(i / 4);
    const py = 68 + 2 * Math.cos(i / 3);
    const lum = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const inCam = x >= cam.c0 && x <= cam.c1 && y >= cam.r0 && y <= cam.r1;
        const onBorder = inCam && (x === cam.c0 || x === cam.c1 || y === cam.r0 || y === cam.r1);
        const head = Math.hypot(x - px, (y - py) * 1.2) < 7;
        const shoulders = y > py + 9 && Math.abs(x - px) < 14 - (py + 9 - y) * -0.5;
        lum[y * W + x] = !inCam ? (stillSky && x < 80 ? 0.85 : rand()) : onBorder && border ? 1 : head || shoulders ? 0.3 : 0.6;
      }
    acc.add(lum);
    obs.push({ t: i / 3, faces: [face((px + 0.5) / W, (py + 0.5) / H, 0.16)], motion: motionIn(0, 1), diff: 0.05 });
  }
  return { edges: acc.result()!, obs, cam: { x: cam.c0 / W, y: cam.r0 / H, w: (cam.c1 + 1 - cam.c0) / W, h: (cam.r1 + 1 - cam.r0) / H } };
}

test("contours stables : ce qui bouge s'annule, les bords fixes restent", async () => {
  const { edges } = await syntheticLive();
  const row = 70;
  const game = edges.gx[row * 160 + 100];
  const camBorder = Math.max(edges.gx[row * 160 + 48], edges.gx[row * 160 + 49]);
  assert.ok(game < 0.1, `jeu : ${game.toFixed(3)}`);
  assert.ok(camBorder > 0.3, `bord de la webcam : ${camBorder.toFixed(3)}`);
});

for (const [border, stillSky] of [[true, false], [false, false], [true, true], [false, true]]) {
  test(`webcam ${border ? "avec" : "sans"} liseré${stillSky ? ", ciel immobile autour" : ""} : on retrouve ses vrais bords, même si la personne bouge`, async () => {
    const { edges, obs, cam } = await syntheticLive(border, stillSky);
    const found = findWebcam(obs, 1280, 720, edges)!;
    assert.ok(found, "webcam trouvée");
    // À 3 % près (le liseré et une petite marge sont retirés), jamais au-delà des bords : pas de jeu dans le cadre.
    for (const [a, b] of [
      [found.x, cam.x],
      [found.y, cam.y],
      [found.x + found.w, cam.x + cam.w],
      [found.y + found.h, cam.y + cam.h],
    ])
      assert.ok(Math.abs(a - b) < 0.03, `${a.toFixed(3)} au lieu de ${b.toFixed(3)}`);
    assert.ok(found.x >= cam.x && found.y >= cam.y && found.x + found.w <= cam.x + cam.w && found.y + found.h <= cam.y + cam.h);
    // Toutes les positions du visage restent dans le cadre.
    for (const o of obs) {
      const f = o.faces[0];
      assert.ok(f.cx - f.w / 2 >= found.x - 0.01 && f.cx + f.w / 2 <= found.x + found.w + 0.01);
    }
  });
}

test("webcam vérifiée par l'IA : cadre à 2 % près calé sur les vrais bords, réponse absurde écartée", async () => {
  const { snapWebcam } = await import("../src/lib/montage/analyze");
  const { boxToRect, rectToBox, verifyWebcam } = await import("../src/lib/montage/webcam-ai");
  const { edges, obs, cam } = await syntheticLive(false, true);
  // Réponse de Gemini en millièmes ; illisible ou vide : null.
  assert.deepEqual(rectToBox(boxToRect([200, 100, 600, 400])!), [200, 100, 600, 400]);
  assert.equal(boxToRect([500, 100, 400, 300]), null);
  assert.equal(boxToRect("[0,0,1,1]"), null);

  // IA un peu à côté (débord sur le ciel à droite, trop basse en haut) : chaque côté revient au vrai bord.
  const ai = { x: cam.x + 0.012, y: cam.y + 0.025, w: cam.w + 0.012, h: cam.h - 0.035 };
  const snapped = snapWebcam(ai, edges, 1280, 720);
  for (const [a, b] of [
    [snapped.x, cam.x],
    [snapped.y, cam.y],
    [snapped.x + snapped.w, cam.x + cam.w],
    [snapped.y + snapped.h, cam.y + cam.h],
  ])
    assert.ok(Math.abs(a - b) < 0.016, `${a.toFixed(3)} au lieu de ${b.toFixed(3)}`); // liseré retiré : 0,8 % de la largeur
  assert.ok(snapped.x + snapped.w <= cam.x + cam.w, "rien du ciel dans le cadre");

  const traits = analyze(obs, 1280, 720, undefined, edges);
  assert.ok(traits.cam, "webcam repérée sur l'appareil");
  const file = new File([new Uint8Array(4)], "live.mp4");
  const frameAt = async () => "/9j/x";
  const good = await verifyWebcam(file, traits, edges, { frameAt, request: async () => ai });
  assert.ok(good && Math.abs(good.x + good.w - (cam.x + cam.w)) < 0.02, JSON.stringify(good));
  // Cadre qui ne contient pas le streamer, ou pas de webcam selon l'IA : on garde celle de l'appareil.
  assert.equal(await verifyWebcam(file, traits, edges, { frameAt, request: async () => ({ x: 0.6, y: 0.1, w: 0.3, h: 0.3 }) }), null);
  assert.equal(await verifyWebcam(file, traits, edges, { frameAt, request: async () => null }), null);
  // Panne : pas d'erreur, la webcam trouvée sur l'appareil reste.
  assert.equal(await verifyWebcam(file, traits, edges, { frameAt, request: async () => { throw new Error("502"); } }), null);
});

test("webcam sans bords nets : cadre serré qui couvre toutes les positions du visage", () => {
  const obs = observe(15, (t) => ({ faces: [face(0.12 + 0.03 * Math.sin(t), 0.8, 0.15)] }));
  const cam = findWebcam(obs, 1920, 1080)!;
  for (const o of obs) {
    const f = o.faces[0];
    assert.ok(f.cx - f.w / 2 >= cam.x - 0.02 && f.cx + f.w / 2 <= cam.x + cam.w + 0.02, "visage dans le cadre");
  }
});

// ---------- Écran partagé : fiabilité ----------

/**
 * Live calme (le streamer parle, le jeu bouge peu, interface fixe partout), webcam en haut à
 * droite : le repérage rate le visage sur une partie des images (petit, de profil, flou).
 */
function calmLive(missEvery: (i: number) => boolean, faceH = 0.12) {
  const detail = motionIn(0, 1, 0, 1, 0.05);
  return observe(20, (t, i) => ({
    faces: missEvery(i) ? [] : [{ ...face(0.85, 0.18, faceH), score: i % 3 ? 0.9 : 0.55 }],
    motion: motionIn(0.1, 0.6, 0.4, 0.9, 0.01, 0.002),
    detail,
  }));
}

for (const [label, miss] of [
  ["visage toujours repéré", () => false],
  ["visage raté une image sur deux", (i: number) => i % 2 === 1],
  ["visage raté par moments (40 %)", (i: number) => i % 5 < 2],
  ["visage raté pendant 3 secondes d'affilée", (i: number) => i >= 15 && i < 24],
] as const) {
  test(`live calme, webcam en haut à droite, ${label} : écran partagé tout du long`, () => {
    const traits = analyze(calmLive(miss), 1920, 1080);
    assert.equal(traits.kind, "live-webcam");
    assert.ok(traits.cam && traits.cam.x > 0.6 && traits.cam.y < 0.2, JSON.stringify(traits.cam));
    const { composition: c } = decide(traits, 0, 20);
    checkTimeline(c, 0, 20);
    assert.deepEqual(
      c.segments.map((s) => s.mode),
      ["split"],
      c.segments.map((s) => `${s.mode} ${s.start}-${s.end}`).join(", "),
    );
    assert.ok(c.cam, "webcam gardée dans la composition");
    assert.ok(c.camFaceBottom! > 0 && c.camFaceBottom! <= 1, `bas du visage : ${c.camFaceBottom}`);
  });
}

test("grosse webcam (visage de 25 % de la hauteur) : repérée", () => {
  const traits = analyze(calmLive(() => false, 0.25), 1920, 1080);
  assert.equal(traits.kind, "live-webcam");
});

test("même extrait analysé plusieurs fois : exactement le même montage", () => {
  const obs = calmLive((i) => i % 3 === 0);
  const runs = Array.from({ length: 5 }, () => decide(analyze(obs, 1920, 1080), 0, 20).composition);
  for (const r of runs.slice(1)) assert.deepEqual(r, runs[0]);
});

test("écran partagé choisi à la main depuis un gros plan : le bas montre le jeu, pas la webcam", async () => {
  const { retarget, camOf } = await import("../src/lib/montage/geometry");
  const cam = { x: 0.72, y: 0, w: 0.28, h: 0.36 };
  const closeUp = { start: 0, end: 5, mode: "full" as const, main: { x: 0.78, y: 0, w: 0.2, h: 0.36 }, reason: "" };
  const split = retarget(closeUp, "split", 1920, 1080, cam);
  assert.equal(split.mode, "split");
  assert.ok(split.main.x + split.main.w <= cam.x + 1e-9, "cadre du jeu à gauche de la webcam");
  assert.equal(split.track, undefined, "pas de suivi hérité du gros plan");
  // La webcam reste connue même si aucun plan n'est en écran partagé.
  assert.deepEqual(camOf({ version: 1, kind: "live-webcam", auto: true, cam, segments: [closeUp] }), cam);
});

test("activations et désactivations successives (éditeur) : rendu stable et accroche qui suit", async () => {
  const { retarget, camOf } = await import("../src/lib/montage/geometry");
  const { needsAutoMontage, createClip } = await import("../src/lib/edit-plan");
  const { splitHookLayout } = await import("../src/lib/video/overlays");
  const auto = decide(analyze(calmLive((i) => i % 4 === 0), 1920, 1080), 0, 20).composition;
  let clip = { ...createClip(0, 20, "9:16"), composition: auto as typeof auto | null };
  const setMode = (mode: "full" | "split" | "fit" | "square") => {
    const c = clip.composition!;
    const segments = c.segments.map((s) => retarget(s, mode, 1920, 1080, camOf(c)));
    clip = { ...clip, composition: { ...c, segments, auto: false } };
  };
  const firstSplit = JSON.stringify(auto.segments[0]);
  for (let round = 0; round < 3; round++) {
    // Choix à la main : plein écran, puis retour à l'écran partagé.
    setMode("full");
    assert.equal(splitHookLayout(clip, 5), null, "plein écran : accroche à sa place habituelle");
    setMode("split");
    const s = clip.composition!.segments[0];
    assert.equal(s.mode, "split");
    assert.deepEqual(s.cam, auto.cam, "même webcam à chaque fois");
    assert.ok(s.main.x + s.main.w <= auto.cam!.x + 1e-9, "le jeu, pas la webcam, en bas");
    assert.equal(splitHookLayout(clip, 5)?.weight, 1, "écran partagé : accroche repositionnée");
    // Recadrage simple : plus de montage, et le moteur ne le remet pas tout seul.
    clip = { ...clip, composition: null };
    assert.equal(needsAutoMontage(clip), false);
    assert.equal(splitHookLayout(clip, 5), null);
    // « Monter automatiquement » : le même montage qu'au départ.
    const again = decide(analyze(calmLive((i) => i % 4 === 0), 1920, 1080), 0, 20).composition;
    assert.equal(JSON.stringify(again.segments[0]), firstSplit);
    clip = { ...clip, composition: again };
  }
  // Clip raccourci : le montage automatique est recalculé pour les nouvelles bornes.
  assert.equal(needsAutoMontage({ ...clip, end: 15 }), true);
});

test("écran partagé : l'écran du bas reste fixe pendant tout l'extrait, même si l'action se déplace", async () => {
  const { mainRectAt } = await import("../src/lib/montage/geometry");
  // L'action parcourt le jeu de gauche à droite pendant 20 s ; webcam en haut à droite.
  const obs = observe(20, (t) => {
    const x = 0.05 + (0.55 * t) / 20;
    return { faces: [face(0.85, 0.18, 0.12)], motion: motionIn(x, x + 0.15, 0.4, 0.9, 0.08, 0.002) };
  });
  const { composition: c } = decide(analyze(obs, 1920, 1080), 0, 20);
  const splits = c.segments.filter((s) => s.mode === "split");
  assert.ok(splits.length > 0, c.segments.map((s) => s.mode).join(","));
  const ref = splits[0].main;
  for (const s of splits) {
    assert.equal(s.track, undefined, "pas de suivi en écran partagé");
    assert.deepEqual(s.main, ref, "même cadre pour tous les plans en écran partagé");
    for (let t = s.start; t <= s.end; t += 0.25) assert.deepEqual(mainRectAt(s, t), ref, `t = ${t}`);
  }
  assert.ok(ref.x + ref.w <= c.cam!.x + 1e-9, "le cadre fixe reste à côté de la webcam");
  // Montage enregistré avant ce correctif (avec suivi) : rendu fixe lui aussi.
  const old = { ...splits[0], track: [{ t: 0, x: 0.2, y: 0.5 }, { t: 10, x: 0.6, y: 0.5 }] };
  assert.deepEqual(mainRectAt(old, 9), old.main);
});

// ---------- Écran partagé : le bas montre le centre de l'écran, jamais le streamer ----------

const overlapArea = (a: { x: number; y: number; w: number; h: number }, b: typeof a) =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

for (const [label, camFace, action] of [
  ["webcam en bas à gauche, action juste à côté", face(0.1, 0.84, 0.09), [0.05, 0.4]],
  ["webcam en bas à gauche, action au centre", face(0.1, 0.84, 0.09), [0.35, 0.65]],
  ["webcam en haut à droite, action à droite", face(0.88, 0.16, 0.1), [0.6, 0.95]],
  ["webcam en haut à gauche, action partout", face(0.12, 0.16, 0.1), [0, 1]],
  ["grosse webcam en bas à droite", face(0.8, 0.78, 0.22), [0.2, 0.6]],
] as const) {
  test(`écran partagé, ${label} : le bas ne remontre pas la webcam et reste centré`, async () => {
    const { retarget } = await import("../src/lib/montage/geometry");
    const obs = observe(20, () => ({ faces: [camFace], motion: motionIn(action[0], action[1], 0.3, 0.9) }));
    const traits = analyze(obs, 1920, 1080);
    assert.equal(traits.kind, "live-webcam");
    const { composition: c } = decide(traits, 0, 20);
    const splits = c.segments.filter((s) => s.mode === "split");
    assert.ok(splits.length > 0, c.segments.map((s) => s.mode).join(","));
    for (const s of splits) {
      // Ni la zone montrée en haut, ni la webcam repérée : le streamer n'apparaît qu'une fois.
      assert.equal(overlapArea(s.main, s.cam!), 0, `bas ${JSON.stringify(s.main)} / haut ${JSON.stringify(s.cam)}`);
      assert.equal(overlapArea(s.main, traits.cam!), 0, "le bas évite la webcam repérée");
      // Partie centrale : aussi près du centre de l'image que la webcam le permet.
      const cx = s.main.x + s.main.w / 2;
      const camRight = c.cam!.x + c.cam!.w / 2 > 0.5;
      const limit = camRight ? s.main.x : s.main.x + s.main.w; // côté opposé à la webcam
      assert.ok(Math.abs(cx - 0.5) < 1e-6 || Math.abs(limit - (camRight ? 0 : 1)) > 1e-6, `centré au plus près : ${cx.toFixed(3)}`);
    }
    // Même cadre si l'écran partagé est choisi à la main depuis un autre plan.
    const other = { ...splits[0], mode: "fit" as const, main: { x: 0, y: 0, w: 1, h: 1 }, cam: undefined, camShare: undefined };
    assert.deepEqual(retarget(other, "split", 1920, 1080, c.cam!).main, splits[0].main, "même cadre à la main");
  });
}

test("montage automatique d'une version précédente du moteur : refait une fois, sauf s'il a été modifié à la main", async () => {
  const { needsAutoMontage, createClip, MONTAGE_ENGINE } = await import("../src/lib/edit-plan");
  const obs = observe(20, () => ({ faces: [face(0.1, 0.84, 0.09)], motion: motionIn(0.05, 0.4, 0.3, 0.9) }));
  const { composition } = decide(analyze(obs, 1920, 1080), 0, 20);
  assert.equal(composition.engine, MONTAGE_ENGINE);
  const clip = { ...createClip(0, 20, "9:16"), composition };
  assert.equal(needsAutoMontage(clip), false, "montage actuel : gardé");
  // Ancien montage (avant la version 8 : pas de numéro), par exemple sans écran partagé ou avec le streamer en double.
  const { engine: _, ...old } = composition;
  assert.equal(needsAutoMontage({ ...clip, composition: old }), true, "ancien montage automatique : recalculé");
  assert.equal(needsAutoMontage({ ...clip, composition: { ...old, auto: false } }), false, "modifié à la main : jamais remplacé");
});

// ---------- Webcam repérée dans toutes les situations courantes de live (moteur 8) ----------

/** Live de 30 s : jeu agité à droite, visages donnés par `at` (streamer, et d'éventuels autres). */
function live30(at: (t: number, i: number) => FaceBox[]) {
  return observe(30, (t, i) => ({ faces: at(t, i), motion: motionIn(0.3, 0.95), detail: motionIn(0, 1, 0, 1, 0.05) }));
}
const splitShare = (traits: ReturnType<typeof analyze>, duration: number) =>
  decide(traits, 0, duration).composition.segments.filter((s) => s.mode === "split" || s.mode === "screen").reduce((sum, s) => sum + s.end - s.start, 0) / duration;
const wobble = (f: FaceBox, i: number) => ({ ...f, cx: f.cx + 0.004 * Math.sin(i * 1.7), cy: f.cy + 0.003 * Math.cos(i * 1.3) });

for (const [label, at, check] of [
  ["visages du jeu dans un autre coin (45 % du temps)", (_t: number, i: number) => [wobble(face(0.12, 0.82, 0.09), i), ...(i % 20 < 9 ? [{ ...face(0.8, 0.2, 0.12), score: 0.8 }] : [])], (c: { x: number }) => c.x < 0.2],
  ["visages du jeu partout, souvent", (_t: number, i: number) => [wobble(face(0.12, 0.82, 0.09), i), ...(i % 3 ? [{ ...face(0.6 + 0.2 * Math.sin(i), 0.15 + ((i * 37) % 70) / 100, 0.1), score: 0.85 }] : [])], (c: { x: number }) => c.x < 0.2],
  ["grande webcam : visage à x = 0,30", (_t: number, i: number) => [wobble(face(0.3, 0.75, 0.14), i)], () => true],
  ["webcam floue : scores de 0,45 à 0,58", (_t: number, i: number) => [{ ...wobble(face(0.12, 0.82, 0.09), i), score: 0.45 + (0.13 * ((i * 7) % 10)) / 10 }], () => true],
  ["petite webcam : visage de 3,5 %", (_t: number, i: number) => [wobble(face(0.08, 0.88, 0.035), i)], () => true],
  ["streamer qui regarde ailleurs : vu 35 % du temps", (_t: number, i: number) => (i % 20 < 7 ? [wobble(face(0.12, 0.82, 0.09), i)] : []), () => true],
  ["webcam au milieu à gauche, sans bords nets", (_t: number, i: number) => [wobble(face(0.1, 0.5, 0.1), i)], (c: { x: number }) => c.x < 0.05],
  ["grosse face cam (visage 34 %) dans un coin", (t: number) => [face(0.2 + 0.05 * Math.sin(t), 0.65, 0.34)], () => true],
  ["webcam en haut à droite et invités d'un chat vidéo à gauche", (_t: number, i: number) => [wobble(face(0.87, 0.16, 0.1), i), ...(i % 2 ? [{ ...face(0.1, 0.5, 0.06), score: 0.7 }] : [])], (c: { x: number }) => c.x > 0.6],
] as const) {
  test(`webcam repérée, ${label} : écran partagé tout du long`, () => {
    const traits = analyze(live30(at), 1920, 1080);
    assert.equal(traits.kind, "live-webcam");
    assert.ok(check(traits.cam!), `webcam au bon endroit : ${JSON.stringify(traits.cam)}`);
    assert.equal(splitShare(traits, 30), 1);
  });
}

test("deux personnes dans la webcam : le cadre les garde toutes les deux", () => {
  const traits = analyze(live30((_t, i) => [wobble(face(0.08, 0.82, 0.08), i), wobble(face(0.2, 0.83, 0.08), i)]), 1920, 1080);
  const cam = traits.cam!;
  for (const x of [0.08, 0.2]) assert.ok(cam.x < x - 0.02 && cam.x + cam.w > x + 0.02, `x = ${x} dans ${JSON.stringify(cam)}`);
});

/**
 * Live rendu en vraies images 160 × 90 (contours stables mesurés) : webcam n'importe où, jeu
 * agité, streamer plus ou moins visible ; ou pièce immobile avec des personnes (pas un live).
 */
async function renderedScene(o: {
  cam?: Rect;
  faceH?: number;
  seen?: (i: number) => boolean;
  border?: boolean;
  score?: number;
  room?: boolean;
  people?: readonly { x: number; y: number; h: number }[];
}) {
  const { EdgeAccumulator } = await import("../src/lib/montage/observe");
  const W = 160;
  const H = 90;
  let seed = 11;
  const rand = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  const room = Float32Array.from({ length: W * H }, (_, i) => 0.3 + ((0.4 * (((i * 2654435761) >>> 0) % 1000)) / 1000) * ((i % W) % 13 < 2 ? 1 : 0.4));
  const acc = new EdgeAccumulator(W, H);
  const obs: Observation[] = [];
  const faceH = o.faceH ?? 0.12;
  for (let i = 0; i < 60; i++) {
    const c = o.cam;
    const px = c ? c.x + c.w / 2 + c.w * 0.12 * Math.sin(i / 5) : 0;
    const py = c ? c.y + c.h * 0.45 : 0;
    const lum = new Float32Array(W * H);
    for (let y = 0; y < H; y++)
      for (let x = 0; x < W; x++) {
        const fx = (x + 0.5) / W;
        const fy = (y + 0.5) / H;
        let v = o.room ? room[y * W + x] + (rand() - 0.5) * 0.02 : rand();
        if (c && fx >= c.x && fx <= c.x + c.w && fy >= c.y && fy <= c.y + c.h) {
          const onBorder = o.border && (Math.abs(fx - c.x) < 1 / W || Math.abs(fx - c.x - c.w) < 1 / W || Math.abs(fy - c.y) < 1 / H || Math.abs(fy - c.y - c.h) < 1 / H);
          v = onBorder ? 1 : Math.hypot(((fx - px) * 16) / 9, fy - py) < faceH * 0.55 ? 0.25 : 0.62;
        }
        for (const p of o.people ?? []) if (Math.hypot(((fx - p.x) * 16) / 9, fy - p.y) < p.h * 0.55) v = 0.25 + 0.05 * Math.sin(i);
        lum[y * W + x] = v;
      }
    acc.add(lum);
    const faces: FaceBox[] = [];
    if (c && (o.seen ?? (() => true))(i)) faces.push({ ...face(px, py, faceH), score: o.score ?? 0.85 });
    for (const p of o.people ?? []) faces.push(face(p.x + 0.01 * Math.sin(i / 3), p.y, p.h));
    const motion = o.room
      ? motionIn(0, 0, 0, 0, 0, 0.001).map((m, k) => ((o.people ?? []).some((p) => Math.abs(((k % GRID_COLS) + 0.5) / GRID_COLS - p.x) < 0.12) ? 0.02 : m))
      : motionIn(0, 1, 0, 1, 0.05);
    obs.push({ t: i / 3, faces, motion, diff: 0.04 });
  }
  return analyze(obs, 1920, 1080, undefined, acc.result()!);
}

for (const [label, scene, truth] of [
  ["au milieu à gauche, sans liseré", { cam: { x: 0, y: 0.32, w: 0.24, h: 0.34 } }, { x: 0, y: 0.32, w: 0.24, h: 0.34 }],
  ["en bas au centre", { cam: { x: 0.37, y: 0.68, w: 0.26, h: 0.32 }, faceH: 0.11, border: true }, { x: 0.37, y: 0.68, w: 0.26, h: 0.32 }],
  ["en haut au centre", { cam: { x: 0.38, y: 0, w: 0.24, h: 0.3 }, faceH: 0.1 }, { x: 0.38, y: 0, w: 0.24, h: 0.3 }],
  ["très grosse (visage 34 %)", { cam: { x: 0, y: 0.25, w: 0.42, h: 0.75 }, faceH: 0.34, border: true }, { x: 0, y: 0.25, w: 0.42, h: 0.75 }],
  ["streamer vu 20 % du temps", { cam: { x: 0.02, y: 0.62, w: 0.26, h: 0.36 }, seen: (i: number) => i % 10 < 2 }, { x: 0.02, y: 0.62, w: 0.26, h: 0.36 }],
  ["petite et floue, vue 40 % du temps", { cam: { x: 0.8, y: 0.02, w: 0.18, h: 0.24 }, faceH: 0.06, seen: (i: number) => i % 5 < 2, score: 0.5 }, { x: 0.8, y: 0.02, w: 0.18, h: 0.24 }],
] as const) {
  test(`webcam ${label} : ses bords sont retrouvés, écran partagé tout du long`, async () => {
    const traits = await renderedScene(scene);
    assert.equal(traits.kind, "live-webcam");
    const c = traits.cam!;
    for (const [a, b] of [
      [c.x, truth.x],
      [c.y, truth.y],
      [c.x + c.w, truth.x + truth.w],
      [c.y + c.h, truth.y + truth.h],
    ])
      assert.ok(Math.abs(a - b) < 0.05, `${a.toFixed(3)} au lieu de ${b.toFixed(3)} (${JSON.stringify(c)})`);
    assert.equal(splitShare(traits, 20), 1);
  });
}

for (const [label, scene] of [
  ["interview, visage centré", { room: true, people: [{ x: 0.5, y: 0.4, h: 0.3 }] }],
  ["interview cadrée à gauche", { room: true, people: [{ x: 0.33, y: 0.38, h: 0.28 }] }],
  ["podcast à deux", { room: true, people: [{ x: 0.27, y: 0.42, h: 0.2 }, { x: 0.73, y: 0.42, h: 0.2 }] }],
  ["podcast en plan large, invités près des bords", { room: true, people: [{ x: 0.15, y: 0.45, h: 0.14 }, { x: 0.85, y: 0.45, h: 0.14 }] }],
  ["jeu sans webcam", {}],
] as const) {
  test(`pas de webcam inventée : ${label}`, async () => {
    const traits = await renderedScene(scene);
    assert.equal(traits.cam, null);
    assert.notEqual(traits.kind, "live-webcam");
    assert.equal(splitShare(traits, 20), 0);
  });
}

// ---------- Repérage des visages : vues agrandies des bords ----------

test("vues agrandies : 8 carrés le long des bords, dans l'image ; aucune pour une vidéo verticale", async () => {
  const { borderViews } = await import("../src/lib/montage/observe");
  const views = borderViews(1920, 1080);
  assert.equal(views.length, 8);
  for (const v of views) {
    assert.ok(v.x >= 0 && v.y >= 0 && v.x + v.w <= 1 + 1e-9 && v.y + v.h <= 1 + 1e-9);
    assert.ok(Math.abs(v.w * 1920 - v.h * 1080) < 1e-6, "carrée");
  }
  // Chaque position de webcam courante est entièrement dans au moins une vue.
  for (const [x, y] of [[0.05, 0.05], [0.95, 0.95], [0.05, 0.5], [0.5, 0.92], [0.5, 0.08], [0.93, 0.5]])
    assert.ok(views.some((v) => x >= v.x && x <= v.x + v.w && y >= v.y && y <= v.y + v.h), `${x}, ${y}`);
  assert.deepEqual(borderViews(1080, 1920), []);
});

test("vues agrandies : position remise à l'échelle de l'image, visage vu deux fois gardé une fois", async () => {
  const { fromView, mergeFaces } = await import("../src/lib/montage/observe");
  const view = { x: 0.75, y: 0.55, w: 0.25, h: 0.45 };
  const f = fromView({ cx: 0.5, cy: 0.5, w: 0.2, h: 0.2, score: 0.7 }, view);
  for (const [k, v] of Object.entries({ cx: 0.875, cy: 0.775, w: 0.05, h: 0.09, score: 0.7 }))
    assert.ok(Math.abs((f[k as keyof typeof f] ?? NaN) - v) < 1e-9, `${k} : ${f[k as keyof typeof f]}`);
  const whole = [{ ...f, cx: 0.876, score: 0.55 }];
  const merged = mergeFaces(whole, [f, { cx: 0.1, cy: 0.1, w: 0.02, h: 0.04, score: 0.6 }]);
  assert.equal(merged.length, 2, "même visage fusionné, l'autre ajouté");
  assert.equal(merged[0].score, 0.7, "version la plus sûre gardée");
});

test("vues agrandies : toutes examinées régulièrement, celle du streamer à chaque image, pas celles déjà nettes", async () => {
  const { borderViews, viewsToScan } = await import("../src/lib/montage/observe");
  const views = borderViews(1920, 1080);
  const never = views.map(() => -Infinity);
  assert.equal(viewsToScan(0, never, views, []).length, 8, "première image : tout");
  assert.equal(viewsToScan(1, never, views, []).length, 0, "entre deux balayages : rien");
  const hot = never.map((v, k) => (k === 3 ? 0 : v));
  assert.deepEqual(viewsToScan(1, hot, views, []), [3], "vue du streamer suivie");
  // Visage déjà net et assez grand sur l'image entière : pas besoin d'agrandir.
  assert.deepEqual(viewsToScan(1, hot, views, [{ ...face(0.9, 0.8, 0.15), score: 0.95 }]), []);
});

// ---------- Changements de scène dans un live (moteur 9) ----------

test("live : le streamer retire sa webcam puis passe en plein écran → écran partagé, carré flouté, plein écran ; jamais d'image entière", () => {
  const cam = face(0.1, 0.84, 0.09);
  // 0–10 s : webcam + jeu ; 10–20 s : écran seul ; 20–30 s : streamer en plein écran ; 30–40 s : retour.
  const obs = observe(40, (t, i) => {
    const cut = [30, 60, 90].includes(i) ? { diff: 0.6 } : {};
    if (t < 10 || t >= 30) return { faces: [cam], motion: motionIn(0.25, 1, 0, 0.75), ...cut };
    if (t < 20) return { faces: [], motion: motionIn(0.2, 0.8, 0.2, 0.8), ...cut };
    return { faces: [face(0.5 + 0.01 * Math.sin(i), 0.4, 0.38)], motion: motionIn(0.3, 0.7, 0, 1), ...cut };
  });
  const traits = analyze(obs, 1920, 1080, voice(40));
  assert.equal(traits.kind, "live-webcam");
  const { composition: c } = decide(traits, 0, 40);
  checkTimeline(c, 0, 40);
  const at = (t: number) => c.segments.find((s) => t >= s.start && t < s.end)!;
  assert.equal(at(5).mode, "split");
  assert.equal(at(15).mode, "square");
  assert.match(at(15).reason, /Webcam retirée/);
  assert.equal(at(25).mode, "full");
  assert.match(at(25).reason, /plein écran/);
  // Plein écran sur le streamer : le cadre suit son visage (pas l'ancienne zone de la webcam).
  const full = at(25).main;
  assert.ok(full.x < 0.5 && full.x + full.w > 0.5 && full.w > traits.cam!.w, "cadre autour du visage en grand");
  assert.equal(at(35).mode, "split");
  assert.ok(!c.segments.some((s) => s.mode === "fit"), "pas d'image entière");
  for (const s of c.segments.slice(1)) {
    assert.ok([10, 20, 30].some((b) => Math.abs(s.start - b) < 1e-6), `changement à ${s.start} s, pile sur la coupe`);
    assert.equal(s.cut, true, "changement net (sans fondu) sur la coupure");
  }
});

test("live : streamer qui regarde ailleurs 5 s (sans changement de plan) → écran partagé tout du long", () => {
  const cam = face(0.1, 0.84, 0.09);
  const obs = observe(30, (t) => ({ faces: t >= 10 && t < 15 ? [] : [cam], motion: motionIn(0.25, 1, 0, 0.75) }));
  const { composition: c } = decide(analyze(obs, 1920, 1080, voice(30)), 0, 30);
  assert.ok(c.segments.every((s) => s.mode === "split"), JSON.stringify(c.segments.map((s) => [s.start, s.mode])));
});

// ---------- Changements de scène sur de vrais lives (moteur 10) ----------

/** Live de 40 s : webcam 0–14 s et 28–40 s ; entre les deux, `middle` ; repérage des visages imparfait. */
function realLive(seed: number, middle: (t: number, i: number, rnd: () => number) => Partial<Observation>, cuts = [42, 84]) {
  let s = seed;
  const rnd = () => (s = (s * 16807) % 2147483647) / 2147483647;
  const cam = face(0.1, 0.84, 0.09);
  return observe(40, (t, i) => {
    const base = { diff: cuts.includes(i) ? 0.15 : 0.02 + rnd() * 0.02 };
    if (t < 14 || t >= 28) return { ...base, faces: rnd() < 0.85 ? [{ ...cam, score: 0.7 }] : [], motion: motionIn(0.25, 1, 0, 0.75) };
    return { ...base, ...middle(t, i, rnd) };
  });
}
const modesOf = (c: Composition) => c.segments.map((x) => `${x.start}-${x.end}:${x.mode}`).join(" ");

test("vrai live : streamer en plein écran, visage raté une image sur deux et pas très gros → plein écran sur toute la scène", () => {
  for (const [h, seen] of [[0.14, 0.6], [0.22, 0.55], [0.3, 0.4]]) {
    for (const seed of [3, 7, 11]) {
      const obs = realLive(seed, (t, i, rnd) => ({
        faces: rnd() < seen ? [{ ...face(0.48 + rnd() * 0.04, 0.42, h * (0.9 + rnd() * 0.2)), score: 0.5 + rnd() * 0.45 }] : [],
        motion: motionIn(0.3, 0.7, 0, 1, 0.03),
      }));
      const traits = analyze(obs, 1920, 1080, voice(40));
      const { composition: c } = decide(traits, 0, 40);
      checkTimeline(c, 0, 40);
      assert.equal(modesOf(c), "0-14:split 14-28:full 28-40:split", `visage ${h}, vu ${seen * 100} % (essai ${seed})`);
      const full = c.segments[1].main;
      assert.ok(full.x < 0.5 && full.x + full.w > 0.5, "cadre sur le streamer, pas sur l'ancienne webcam");
    }
  }
});

test("vrai live : plein écran avec mouvements brusques (fausses coupures) → pas de va-et-vient", () => {
  for (const seed of [3, 7, 11, 19, 23]) {
    const obs = realLive(
      seed,
      (t, i, rnd) => ({
        faces: rnd() < 0.4 ? [{ ...face(0.5, 0.42, 0.2), score: 0.5 + rnd() * 0.4 }] : [],
        motion: motionIn(0.3, 0.7, 0, 1, 0.03),
        ...(i % 7 === 0 ? { diff: 0.15 } : {}),
      }),
    );
    const { composition: c } = decide(analyze(obs, 1920, 1080, voice(40)), 0, 40);
    assert.equal(modesOf(c), "0-14:split 14-28:full 28-40:split", `essai ${seed}`);
  }
});

test("vrai live : passage en plein écran en fondu lent (aucune coupure nette) → repéré quand même", () => {
  for (const seed of [3, 7, 11]) {
    const obs = realLive(
      seed,
      (t, i, rnd) => ({ faces: rnd() < 0.55 ? [{ ...face(0.5, 0.42, 0.22), score: 0.7 }] : [], motion: motionIn(0.3, 0.7, 0, 1, 0.03) }),
      [],
    );
    const { composition: c } = decide(analyze(obs, 1920, 1080, voice(40)), 0, 40);
    assert.equal(c.segments.length, 3, modesOf(c));
    assert.equal(c.segments[1].mode, "full");
    assert.ok(Math.abs(c.segments[1].start - 14) <= 1.5 && Math.abs(c.segments[1].end - 28) <= 1.5, modesOf(c));
  }
});

test("vrai live : visage d'un personnage du jeu pendant que la webcam est là → écran partagé gardé", () => {
  const obs = realLive(5, (t, i, rnd) => ({
    faces: [...(rnd() < 0.85 ? [{ ...face(0.1, 0.84, 0.09), score: 0.7 }] : []), ...(rnd() < 0.6 ? [face(0.6, 0.4, 0.25)] : [])],
    motion: motionIn(0.25, 1, 0, 0.75),
  }), []);
  const { composition: c } = decide(analyze(obs, 1920, 1080, voice(40)), 0, 40);
  assert.equal(modesOf(c), "0-40:split");
});

test("vrai live : écran seul puis plein écran sans retour de la webcam → carré flouté puis plein écran", () => {
  const obs = realLive(
    9,
    (t, i, rnd) =>
      t < 21
        ? { faces: [], motion: motionIn(0, 1, 0, 1) }
        : { faces: rnd() < 0.5 ? [{ ...face(0.5, 0.42, 0.22), score: 0.7 }] : [], motion: motionIn(0.3, 0.7, 0, 1, 0.03) },
    [42, 63, 84],
  );
  const { composition: c } = decide(analyze(obs, 1920, 1080, voice(40)), 0, 40);
  assert.equal(modesOf(c), "0-14:split 14-21:square 21-28:full 28-40:split");
});

test("timeline : chaque scène du live est un plan à part, avec sa scène ; une réaction ne coupe pas une scène", () => {
  // Réaction forte juste avant le passage en plein écran : la scène webcam reste en écran partagé
  // jusqu'à la coupure, puis plein écran sur le streamer.
  const obs = realLive(
    7,
    (t, i, rnd) => ({ faces: rnd() < 0.6 ? [{ ...face(0.5, 0.42, 0.24), score: 0.7 }] : [], motion: motionIn(0.3, 0.7, 0, 1, 0.03) }),
  );
  const traits = analyze(obs, 1920, 1080, voice(40, [[10.5, 14]]));
  const { composition: c } = decide(traits, 0, 40);
  checkTimeline(c, 0, 40);
  assert.equal(modesOf(c), "0-14:split 14-28:full 28-40:split");
  assert.deepEqual(c.segments.map((s) => s.scene), ["overlay", "camera", "overlay"]);
  // Aucun plan ne chevauche deux scènes ; chaque plan d'un live connaît sa scène.
  for (const s of c.segments) {
    const inside = traits.moments.filter((m) => m.t >= s.start + 0.01 && m.t < s.end - 0.01);
    assert.ok(inside.every((m) => (m.scene ?? "overlay") === s.scene), `plan ${s.start}-${s.end} sur une seule scène`);
  }
});

test("timeline : changer le cadrage d'une scène sélectionnée ne touche que cette période", async () => {
  const { withSegmentMode } = await import("../src/lib/montage/geometry");
  const obs = realLive(3, (t, i, rnd) => ({ faces: rnd() < 0.5 ? [{ ...face(0.5, 0.42, 0.22), score: 0.7 }] : [], motion: motionIn(0.3, 0.7, 0, 1, 0.03) }));
  const { composition: c } = decide(analyze(obs, 1920, 1080, voice(40)), 0, 40);
  const k = c.segments.findIndex((s) => s.scene === "camera");
  const edited = withSegmentMode(c, k, "square", 1920, 1080);
  assert.equal(edited.auto, false, "montage passé en manuel");
  assert.equal(edited.segments[k].mode, "square");
  assert.equal(edited.segments[k].scene, "camera", "la scène reste repérée");
  assert.equal(edited.segments[k].start, 14);
  assert.equal(edited.segments[k].end, 28);
  edited.segments.forEach((s, i) => i !== k && assert.deepEqual(s, c.segments[i], "autres plans intacts"));
});

// ---------- Moteur 15 : cadrage optimal recalculé pour chaque plan ----------

test("plans exacts : un plein écran de 0,8 s entre deux plans webcam garde son propre cadrage", () => {
  const cam = face(0.1, 0.84, 0.09);
  // Plans : 0–5,4 s webcam + jeu ; 5,4–6,2 s streamer en plein écran (0,8 s) ; 6,2–12 s webcam + jeu.
  const obs = observe(12, (t) =>
    t >= 5.4 && t < 6.2
      ? { faces: [face(0.5, 0.42, 0.3)], motion: motionIn(0.3, 0.7, 0, 1, 0.03) }
      : { faces: [cam], motion: motionIn(0.25, 1, 0, 0.75) },
  );
  const cuts = [5.4, 6.2].map((t) => ({ index: obs.findIndex((o) => o.t >= t - 1e-6), t, change: 0.9 }));
  // Avant (moteur 14) : le plan court rejoignait son voisin, écran partagé partout.
  const before = decide(analyze(obs, 1920, 1080, voice(12), undefined, { cuts }), 0, 12).composition;
  assert.equal(modesOf(before), "0-12:split");
  // Moteur 15 : chaque plan a son cadrage, pile sur ses bornes.
  const c = decide(analyze(obs, 1920, 1080, voice(12), undefined, { cuts, exactShots: true }), 0, 12).composition;
  assert.equal(modesOf(c), "0-5.4:split 5.4-6.2:full 6.2-12:split");
});

test("plans exacts : un plan court sans indice (visage raté) garde la webcam du plan voisin", () => {
  const cam = face(0.1, 0.84, 0.09);
  const obs = observe(12, (t) => ({ faces: t >= 5.4 && t < 6 ? [] : [cam], motion: motionIn(0.25, 1, 0, 0.75) }));
  const cuts = [5.4, 6].map((t) => ({ index: obs.findIndex((o) => o.t >= t - 1e-6), t, change: 0.9 }));
  const c = decide(analyze(obs, 1920, 1080, voice(12), undefined, { cuts, exactShots: true }), 0, 12).composition;
  assert.ok(c.segments.every((s) => s.mode === "split"), modesOf(c));
});

test("plans exacts : vidéo ordinaire, chaque plan reçoit la composition la mieux notée pour lui seul", () => {
  // 0–4 s : un visage (interview) ; 4–5 s : plan large, action sur toute la largeur ; 5–9 s : visage.
  const obs = observe(9, (t) =>
    t >= 4 && t < 5 ? { faces: [], motion: motionIn(0, 1, 0.2, 0.8) } : { faces: [face(0.5, 0.4, 0.3, 1)], motion: motionIn(0.4, 0.6, 0.2, 0.7) },
  );
  const cuts = [4, 5].map((t) => ({ index: obs.findIndex((o) => o.t >= t - 1e-6), t, change: 0.9 }));
  const c = decide(analyze(obs, 1920, 1080, voice(9), undefined, { cuts, exactShots: true }), 0, 9).composition;
  const at = (t: number) => c.segments.find((s) => t >= s.start && t < s.end)!;
  assert.equal(at(2).mode, "full");
  assert.notEqual(at(4.5).mode, "full", modesOf(c));
  assert.equal(at(7).mode, "full");
  assert.ok(Math.abs(at(4.5).start - 4) < 1e-9 && Math.abs(at(4.5).end - 5) < 1e-9, modesOf(c));
});

test("coupure déplacée à la main : la limite de cadrage la suit (changement net, pile sur la coupure)", () => {
  const seg = (start: number, end: number, mode: Composition["segments"][number]["mode"]) => ({ start, end, mode, main: { x: 0, y: 0, w: 1, h: 1 }, reason: "" });
  const c: Composition = { version: 1, kind: "classic", auto: true, segments: [seg(10, 14, "split"), seg(14, 20, "full"), seg(20, 25, "square")] };
  // Coupure de 14 à 14,5 s : le plein écran commence à 14,5 s, le plan d'avant finit là.
  const moved = moveSegmentBoundary(c, 14, 14.5);
  assert.deepEqual(moved.segments.map((s) => [s.start, s.end, s.mode]), [[10, 14.5, "split"], [14.5, 20, "full"], [20, 25, "square"]]);
  assert.equal(c.segments[0].end, 14, "la composition d'origine n'est pas modifiée");
  // Pas de limite de cadrage à cet instant (même cadrage de part et d'autre) : inchangée.
  assert.equal(moveSegmentBoundary(c, 16, 16.5), c);
  // Déplacement qui effacerait un plan de cadrage : refusé.
  assert.equal(moveSegmentBoundary(c, 14, 20), c);
  assert.equal(moveSegmentBoundary(c, 14, 9), c);
});
