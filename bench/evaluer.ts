/**
 * Évalue le diviseur de scènes sur le banc d'essai (vidéos + annotations de bench/videos) :
 * pour chaque moteur, précision, rappel, F1, faux positifs, changements manqués et précision
 * temporelle, mesurés SÉPARÉMENT pour les plans (moteur 1) et les scènes narratives (moteur 2).
 *
 *   npx tsx bench/evaluer.ts [dossier des vidéos] [moteurs séparés par des virgules] [sensibilité]
 */
import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { oldEngine } from "./ancien";
import { decode, type DecodedVideo } from "./frames";
import { newEngine } from "./nouveau";
import { score, timing, total, type Score, type Span } from "./metrics";

const dir = resolve(process.argv[2] ?? "bench/videos");
const engines = (process.argv[3] ?? "ancien,nouveau").split(",");
const sensitivity = (process.argv[4] ?? "balanced") as "low" | "balanced" | "high";

/** Tolérances d'appariement (s) : plans (≈ 5 images à 30 i/s, usage habituel) et scènes. */
const SHOT_TOL = 0.17;
const SCENE_TOL = 0.5;

interface TruthFile {
  name: string;
  duration: number;
  boundaries: { a: number; b: number; type: string }[];
  sceneBoundaries: Span[] | null;
  vfr?: boolean;
}

const RUN: Record<string, (v: DecodedVideo) => { shots: Span[]; scenes: Span[] | null; seconds?: number }> = {
  ancien: (v) => {
    const r = oldEngine(v);
    return { shots: r.shots.map((t) => ({ a: t, b: t })), scenes: r.scenes.map((t) => ({ a: t, b: t })) };
  },
  nouveau: (v) => newEngine(v, sensitivity),
};

/** Vérité terrain d'une coupure : instant de la première image du nouveau plan (fréquence variable). */
function snap(v: DecodedVideo, b: { a: number; b: number }): Span {
  if (b.b - b.a > 1e-6) return { a: b.a, b: b.b };
  const t = v.pts.find((p) => p >= b.a - 1e-4) ?? b.a;
  return { a: t, b: t };
}

const files = readdirSync(dir).filter((f) => f.endsWith(".json") && !f.endsWith(".frames.json"));
const results: Record<string, { name: string; shots: Score; scenes: Score | null; seconds: number }[]> = {};
for (const engine of engines) results[engine] = [];

for (const f of files.sort()) {
  const truth: TruthFile = JSON.parse(readFileSync(join(dir, f), "utf8"));
  const video = decode(join(dir, f.replace(/\.json$/, ".mp4")));
  const shotTruth = truth.boundaries.map((b) => snap(video, b));
  const sceneTruth = truth.sceneBoundaries?.map((b) => snap(video, b)) ?? null;
  for (const engine of engines) {
    const started = performance.now();
    const r = RUN[engine](video);
    const seconds = (performance.now() - started) / 1000;
    results[engine].push({
      name: truth.name,
      shots: score(shotTruth, r.shots, SHOT_TOL),
      scenes: sceneTruth && r.scenes ? score(sceneTruth, r.scenes, SCENE_TOL) : null,
      seconds,
    });
  }
}

const pct = (x: number) => `${(x * 100).toFixed(0)} %`;
const lines: string[] = [];
for (const engine of engines) {
  lines.push(`\n## Moteur « ${engine} »${engine === "nouveau" ? ` (sensibilité ${sensitivity})` : ""}\n`);
  lines.push("| Vidéo | Plans : vrais / trouvés | P | R | F1 | Faux + | Manqués | Écart moyen | À l'image près | Scènes : P | R | F1 | Calcul |");
  lines.push("|---|---|---|---|---|---|---|---|---|---|---|---|---|");
  for (const r of results[engine]) {
    const tm = timing(r.shots.errors);
    lines.push(
      `| ${r.name} | ${r.shots.truth} / ${r.shots.found} | ${pct(r.shots.precision)} | ${pct(r.shots.recall)} | ${pct(r.shots.f1)} | ${r.shots.fp}${r.shots.fp ? ` (${r.shots.falsePositives.join(", ")})` : ""} | ${r.shots.fn}${r.shots.fn ? ` (${r.shots.misses.map((m) => m.a.toFixed(2)).join(", ")})` : ""} | ${(tm.mean * 1000).toFixed(0)} ms | ${pct(tm.exact)} | ${r.scenes ? pct(r.scenes.precision) : "–"} | ${r.scenes ? pct(r.scenes.recall) : "–"} | ${r.scenes ? pct(r.scenes.f1) : "–"} | ${r.seconds.toFixed(2)} s |`,
    );
  }
  const shots = total(results[engine].map((r) => r.shots));
  const sceneScores = results[engine].flatMap((r) => (r.scenes ? [r.scenes] : []));
  const scenes = total(sceneScores);
  const sc = (x: number) => (sceneScores.length ? `**${pct(x)}**` : "–");
  const tm = timing(shots.errors);
  lines.push(
    `| **Total** | ${shots.truth} / ${shots.found} | **${pct(shots.precision)}** | **${pct(shots.recall)}** | **${pct(shots.f1)}** | ${shots.fp} | ${shots.fn} | ${(tm.mean * 1000).toFixed(0)} ms (max ${(tm.max * 1000).toFixed(0)}) | ${pct(tm.exact)} | ${sc(scenes.precision)} | ${sc(scenes.recall)} | ${sc(scenes.f1)} | |`,
  );
}
const report = lines.join("\n");
console.log(report);
writeFileSync(join(dir, `resultats-${engines.join("-")}-${sensitivity}.md`), report);
