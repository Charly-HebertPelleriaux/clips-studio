/**
 * Préférences de cadrage et compositions à plusieurs personnes (moteur 16) : correspondance styles ↔
 * compositions, styles exclus jamais choisis (obligatoire), style préféré favorisé quand il convient
 * (indication), style impossible écarté, cases qui couvrent l'image.
 */
import assert from "node:assert/strict";
import { test } from "node:test";
import type { FaceBox } from "../src/lib/ai/faces";
import type { Composition } from "../src/lib/edit-plan";
import { analyze, GRID_COLS, GRID_ROWS, type Observation } from "../src/lib/montage/analyze";
import { decide, peopleOf } from "../src/lib/montage/decide";
import { canExclude, cleanExcluded, cleanFraming, framingKey, styleOfMode, type FramingPrefs } from "../src/lib/montage/framing";
import { PEOPLE_CELLS, withSegmentMode } from "../src/lib/montage/geometry";
import { cleanEditing } from "../src/lib/preferences";
import { changeOverride } from "../src/lib/video-preferences";

const face = (cx: number, cy: number, h: number): FaceBox => ({ cx, cy, h, w: (h * 1080) / 1920, score: 0.9 });
const still = () => {
  const out: number[] = [];
  for (let i = 0; i < GRID_ROWS * GRID_COLS; i++) out.push(0.002);
  return out;
};
/** Personnes qui parlent : visages qui bougent un peu, mouvement autour d'eux (comme une vraie vidéo). */
function observe(duration: number, faces: FaceBox[]): Observation[] {
  const out: Observation[] = [];
  for (let i = 0, t = 0; t < duration; i++, t = i / 3) {
    const moved = faces.map((f, k) => ({ ...f, cx: f.cx + 0.006 * Math.sin(i * 1.7 + k), cy: f.cy + 0.004 * Math.cos(i * 1.3 + k) }));
    const motion = still();
    for (let r = 0; r < GRID_ROWS; r++)
      for (let c = 0; c < GRID_COLS; c++) {
        const cx = (c + 0.5) / GRID_COLS;
        const cy = (r + 0.5) / GRID_ROWS;
        if (moved.some((f) => Math.abs(cx - f.cx) < f.w * 1.2 && cy > f.cy - f.h && cy < f.cy + f.h * 2.5)) motion[r * GRID_COLS + c] = 0.03;
      }
    out.push({ t, faces: moved, motion, diff: 0.02 });
  }
  return out;
}
const modes = (c: Composition) => [...new Set(c.segments.map((s) => s.mode))];
const prefs = (p: Partial<FramingPrefs>): FramingPrefs => cleanFraming(p);

const two = [face(0.3, 0.42, 0.22), face(0.7, 0.43, 0.22)];
const three = [face(0.2, 0.42, 0.18), face(0.5, 0.4, 0.2), face(0.8, 0.43, 0.18)];
const four = [face(0.14, 0.42, 0.15), face(0.38, 0.42, 0.15), face(0.62, 0.42, 0.15), face(0.86, 0.42, 0.15)];

test("styles ↔ compositions : Gameplay et Screen Share selon la nature de la vidéo", () => {
  assert.equal(styleOfMode("full", "podcast"), "fill");
  assert.equal(styleOfMode("square", "classic"), "fit");
  assert.equal(styleOfMode("fit", "classic"), "fit");
  assert.equal(styleOfMode("duo", "podcast"), "split");
  assert.equal(styleOfMode("trio", "podcast"), "three");
  assert.equal(styleOfMode("quad", "podcast"), "four");
  assert.equal(styleOfMode("split", "live-webcam"), "gameplay");
  assert.equal(styleOfMode("split", "screen"), "screen");
});

test("préférences nettoyées : jamais Fill et Fit exclus ensemble, préféré exclu → automatique", () => {
  assert.deepEqual(cleanExcluded(["fit", "fill", "four", "four", "nope"]), ["fill", "four"]);
  assert.deepEqual(cleanFraming({ preferred: "four", excluded: ["four"] }), { preferred: "auto", excluded: ["four"] });
  assert.deepEqual(cleanFraming(null), { preferred: "auto", excluded: [] });
  assert.equal(canExclude("fit", ["fill"]), false);
  assert.equal(canExclude("fill", ["split"]), true);
  assert.equal(framingKey(prefs({})), "");
  assert.notEqual(framingKey(prefs({ excluded: ["split"] })), framingKey(prefs({ excluded: ["four"] })));
  // Préférences relues (compte, projet) : contrôlées aussi.
  assert.deepEqual(cleanEditing({ framingPreferred: "gameplay", framingExcluded: ["four", 3, "fit", "fill"] }), {
    framingPreferred: "gameplay",
    framingExcluded: ["fill", "four"],
  });
  assert.deepEqual(cleanEditing({ framingPreferred: "zoom" }), {});
  // Réglage d'une vidéo identique au général (liste dans un autre ordre) : rien de gardé.
  assert.equal(changeOverride(null, "framingExcluded", ["four", "split"], ["split", "four"]), null);
});

test("cases des compositions à plusieurs personnes : toute l'image, sans chevauchement", () => {
  for (const [mode, cells] of Object.entries(PEOPLE_CELLS)) {
    const area = cells.reduce((s, c) => s + c.w * c.h, 0);
    assert.ok(Math.abs(area - 1) < 1e-9, `${mode} : ${area}`);
  }
});

test("podcast à deux : Split (une moitié chacun), chaque visage dans sa case", () => {
  const traits = analyze(observe(20, two), 1920, 1080);
  const { composition: c } = decide(traits, 0, 20);
  assert.deepEqual(modes(c), ["duo"]);
  const people = c.segments[0].people!;
  assert.equal(people.length, 2);
  two.forEach((f, i) => {
    const r = people[i];
    assert.ok(f.cx > r.x && f.cx < r.x + r.w && f.cy > r.y && f.cy < r.y + r.h, `visage ${i + 1} dans sa case`);
  });
  assert.ok(people[0].x + people[0].w / 2 < people[1].x + people[1].w / 2, "de gauche à droite");
});

test("trois et quatre personnes : Three et Four", () => {
  const t3 = decide(analyze(observe(20, three), 1920, 1080), 0, 20).composition;
  assert.deepEqual(modes(t3), ["trio"]);
  assert.equal(t3.segments[0].people!.length, 3);
  const t4 = decide(analyze(observe(20, four), 1920, 1080), 0, 20).composition;
  assert.deepEqual(modes(t4), ["quad"]);
  assert.equal(t4.segments[0].people!.length, 4);
});

test("style exclu : jamais choisi (obligatoire), même quand il serait le meilleur", () => {
  const traits = analyze(observe(20, two), 1920, 1080);
  const { composition: c } = decide(traits, 0, 20, prefs({ excluded: ["split"] }));
  assert.ok(!modes(c).includes("duo"));
  const strict = decide(traits, 0, 20, prefs({ excluded: ["split", "fill"] })).composition;
  assert.ok(modes(strict).every((m) => styleOfMode(m, traits.kind) === "fit"), modes(strict).join());
});

test("style impossible pour la vidéo : jamais forcé (Four préféré avec deux personnes)", () => {
  const traits = analyze(observe(20, two), 1920, 1080);
  const { composition: c } = decide(traits, 0, 20, prefs({ preferred: "four" }));
  assert.ok(!modes(c).includes("quad"));
  assert.deepEqual(modes(c), ["duo"]);
});

test("style préféré : favorisé quand il convient (Fill préféré pour un podcast à deux)", () => {
  const traits = analyze(observe(20, two), 1920, 1080);
  const auto = decide(traits, 0, 20).composition;
  const fill = decide(traits, 0, 20, prefs({ preferred: "fill" })).composition;
  const fit = decide(traits, 0, 20, prefs({ preferred: "fit" })).composition;
  assert.deepEqual(modes(auto), ["duo"]);
  // Le bonus fait gagner un style proche en note ; il ne remplace jamais tout : la raison le dit.
  for (const c of [fill, fit]) {
    if (!modes(c).includes("duo")) assert.ok(c.segments.every((s) => s.reason.includes("préféré")), JSON.stringify(c.segments.map((s) => s.reason)));
  }
  assert.ok(!modes(fit).includes("full"));
});

test("live de jeu : Gameplay exclu → jamais d'écran partagé", () => {
  const cam = face(0.1, 0.84, 0.09);
  const obs: Observation[] = [];
  for (let i = 0, t = 0; t < 30; i++, t = i / 3) {
    const motion: number[] = [];
    for (let r = 0; r < GRID_ROWS; r++)
      for (let col = 0; col < GRID_COLS; col++) {
        const cx = (col + 0.5) / GRID_COLS;
        const cy = (r + 0.5) / GRID_ROWS;
        motion.push(cx >= 0.25 && cy <= 0.75 ? 0.08 : 0.002);
      }
    obs.push({ t, faces: [cam], motion, diff: 0.02 });
  }
  const traits = analyze(obs, 1920, 1080);
  assert.equal(traits.kind, "live-webcam");
  assert.deepEqual(modes(decide(traits, 0, 30).composition), ["split"]);
  const c = decide(traits, 0, 30, prefs({ excluded: ["gameplay"] })).composition;
  assert.ok(!modes(c).includes("split"), modes(c).join());
});

test("studio : revenir à Split à la main seulement si le plan a bien deux personnes repérées", () => {
  const traits = analyze(observe(20, two), 1920, 1080);
  const c = decide(traits, 0, 20).composition;
  const full = withSegmentMode(c, 0, "full", 1920, 1080);
  assert.equal(full.segments[0].mode, "full");
  assert.equal(full.segments[0].people?.length, 2, "personnes gardées");
  assert.equal(withSegmentMode(full, 0, "duo", 1920, 1080).segments[0].mode, "duo");
  assert.equal(withSegmentMode(full, 0, "quad", 1920, 1080).segments[0].mode, "full", "quatre personnes absentes : inchangé");
});

test("personnes à l'image : les petits visages du décor écartés", () => {
  const m = { faces: [face(0.3, 0.4, 0.2), face(0.7, 0.4, 0.21), face(0.5, 0.1, 0.05)] } as Parameters<typeof peopleOf>[0];
  assert.equal(peopleOf(m).length, 2);
});
