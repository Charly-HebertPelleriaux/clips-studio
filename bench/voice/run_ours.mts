// Lance le débruiteur du site sur chaque cas du banc : out-voix-light.f32 et out-voix-normal.f32.
import { readFileSync, writeFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { denoise, type VoiceStrength } from "../../src/lib/audio/denoise";
const root = join(import.meta.dirname, "sets");
const only = process.argv[2];
const reports: Record<string, unknown> = {};
let ms = 0, secs = 0;
for (const name of readdirSync(root).sort()) {
  if (only && !name.includes(only)) continue;
  const buf = readFileSync(join(root, name, "noisy.f32"));
  const x = new Float32Array(buf.buffer, buf.byteOffset, buf.byteLength / 4);
  for (const strength of ["light", "normal", "strong"] as VoiceStrength[]) {
    const t0 = performance.now();
    const r = await denoise([x], 48000, { strength });
    ms += performance.now() - t0; secs += x.length / 48000;
    writeFileSync(join(root, name, `out-voix-${strength}.f32`), Buffer.from(r.planes[0].buffer));
    reports[`${name}|${strength}`] = r.report;
  }
}
writeFileSync(join(import.meta.dirname, "reports.json"), JSON.stringify(reports, null, 1));
console.log(`temps : ${(ms / secs * 60 / 1000).toFixed(1)} s de calcul par minute de son (mono)`);
