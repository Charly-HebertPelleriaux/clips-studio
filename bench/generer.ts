/**
 * Fabrique les vidéos du banc d'essai (bench/videos) et leurs annotations (vérité terrain).
 * Demande ffmpeg (absent du site : outil de développement seulement) et les vidéos d'essai de
 * public/samples (hors de GitHub).
 *
 *   npx tsx bench/generer.ts [dossier des vidéos sources] [dossier de sortie]
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { FPS, H, SCENARIOS, SOURCES, W, truthOf, type ShotSpec } from "./scenarios";

const samples = resolve(process.argv[2] ?? "public/samples");
const out = resolve(process.argv[3] ?? "bench/videos");
const tmp = join(out, "tmp");
mkdirSync(tmp, { recursive: true });

function ffmpeg(args: string[]) {
  const r = spawnSync("ffmpeg", ["-v", "error", "-y", ...args], { encoding: "utf8", maxBuffer: 1 << 26 });
  if (r.status !== 0) throw new Error(`ffmpeg : ${r.stderr}\n${args.join(" ")}`);
}

/** Fabrique un plan : durée exacte en images, 30 i/s, 960 × 540. */
function renderShot(shot: ShotSpec, file: string) {
  const src = SOURCES[shot.src];
  const base = "settb=AVTB,format=yuv420p,setsar=1";
  if ("lavfi" in src) {
    ffmpeg([...(shot.ss ? ["-ss", String(shot.ss)] : []), "-f", "lavfi", "-i", src.lavfi, "-vf", `scale=${W}:${H},fps=${FPS},${base}`, "-frames:v", String(shot.frames), "-c:v", "libx264", "-crf", "12", "-preset", "veryfast", file]);
    return;
  }
  const zoom = shot.extra?.startsWith("zoompan");
  const vf = zoom ? `${src.vf},fps=${FPS},${shot.extra}` : `${src.vf},scale=${W}:${H},fps=${FPS}${shot.extra ? `,${shot.extra}` : ""}`;
  ffmpeg(["-ss", String(shot.ss), "-i", join(samples, src.file), "-vf", `${vf},${base}`, "-frames:v", String(shot.frames), "-an", "-c:v", "libx264", "-crf", "12", "-preset", "veryfast", file]);
}

const only = process.argv[4]?.split(",");
for (const sc of SCENARIOS.filter((x) => !only || only.includes(x.name))) {
  const started = Date.now();
  const files = sc.parts.map((p, k) => {
    const f = join(tmp, `${sc.name}-${k}.mp4`);
    renderShot(p.shot, f);
    return f;
  });
  const graph: string[] = [];
  files.forEach((_, k) => graph.push(`[${k}:v]setpts=PTS-STARTPTS,fps=${FPS},settb=1/${FPS},format=yuv420p,setsar=1[v${k}]`));
  let acc = "v0";
  let length = sc.parts[0].shot.frames / FPS;
  sc.parts.slice(1).forEach((p, i) => {
    const k = i + 1;
    const len = p.shot.frames / FPS;
    const label = `c${k}`;
    if (!p.transition) {
      graph.push(`[${acc}][v${k}]concat=n=2:v=1:a=0,settb=1/${FPS}[${label}]`);
      length += len;
    } else {
      const d = p.transition.frames / FPS;
      graph.push(`[${acc}][v${k}]xfade=transition=${p.transition.type}:duration=${d.toFixed(4)}:offset=${(length - d).toFixed(4)},settb=1/${FPS}[${label}]`);
      length += len - d;
    }
    acc = label;
  });
  let final = acc;
  if (sc.global) {
    graph.push(`[${final}]${sc.global}[g]`);
    final = "g";
  }
  if (sc.vfr) {
    graph.push(`[${final}]select='${sc.vfr}'[s]`);
    final = "s";
  }
  const target = join(out, `${sc.name}.mp4`);
  ffmpeg([
    ...files.flatMap((f) => ["-i", f]),
    "-filter_complex",
    graph.join(";"),
    "-map",
    `[${final}]`,
    ...(sc.vfr ? ["-fps_mode", "passthrough", "-video_track_timescale", "90000"] : ["-r", String(FPS)]),
    "-c:v",
    "libx264",
    "-crf",
    "20",
    "-preset",
    "veryfast",
    "-g",
    "60",
    "-pix_fmt",
    "yuv420p",
    "-movflags",
    "+faststart",
    target,
  ]);
  const truth = { ...truthOf(sc), description: sc.description, checks: sc.checks, vfr: Boolean(sc.vfr) };
  writeFileSync(join(out, `${sc.name}.json`), JSON.stringify(truth, null, 2));
  console.log(`${sc.name} : ${truth.duration.toFixed(2)} s, ${truth.boundaries.length} transitions, ${truth.sceneBoundaries.length + 1} scènes (${((Date.now() - started) / 1000).toFixed(1)} s)`);
}
if (!existsSync(out)) process.exit(1);
