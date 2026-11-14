/**
 * Lecture d'une vidéo du banc image par image (ffmpeg), comme le moteur la lit dans le navigateur :
 * TOUTES les images, chacune avec son instant de présentation réel (PTS), réduites à 160 × 90.
 * Résultat gardé en cache (fichier .frames) pour relancer l'évaluation sans tout redécoder.
 */
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync, writeFileSync } from "node:fs";

export const FW = 160;
export const FH = 90;

export interface DecodedVideo {
  /** Instant de présentation de chaque image (s). */
  pts: number[];
  /** Images RGBA 160 × 90, à la suite. */
  rgba: Uint8Array;
  width: number;
  height: number;
}

export function frameAt(v: DecodedVideo, i: number): Uint8Array {
  const size = FW * FH * 4;
  return v.rgba.subarray(i * size, (i + 1) * size);
}

export function decode(file: string, cache = `${file}.frames`): DecodedVideo {
  if (existsSync(cache) && existsSync(`${cache}.json`)) {
    const meta = JSON.parse(readFileSync(`${cache}.json`, "utf8"));
    return { ...meta, rgba: new Uint8Array(readFileSync(cache)) };
  }
  const probe = spawnSync(
    "ffprobe",
    ["-v", "error", "-select_streams", "v:0", "-show_entries", "frame=best_effort_timestamp_time:stream=width,height", "-of", "json", file],
    { encoding: "utf8", maxBuffer: 1 << 28 },
  );
  const info = JSON.parse(probe.stdout);
  const pts: number[] = info.frames.map((f: { best_effort_timestamp_time: string }) => Number(f.best_effort_timestamp_time));
  const t0 = pts[0] ?? 0;
  const raw = spawnSync(
    "ffmpeg",
    ["-v", "error", "-i", file, "-vf", `scale=${FW}:${FH}:flags=area`, "-fps_mode", "passthrough", "-f", "rawvideo", "-pix_fmt", "rgba", "-"],
    { maxBuffer: 1 << 30 },
  );
  const rgba = new Uint8Array(raw.stdout);
  const n = Math.min(pts.length, rgba.length / (FW * FH * 4));
  const meta = { pts: pts.slice(0, n).map((t) => +(t - t0).toFixed(6)), width: info.streams[0].width, height: info.streams[0].height };
  writeFileSync(cache, rgba.subarray(0, n * FW * FH * 4));
  writeFileSync(`${cache}.json`, JSON.stringify(meta));
  return { ...meta, rgba: rgba.subarray(0, n * FW * FH * 4) };
}
