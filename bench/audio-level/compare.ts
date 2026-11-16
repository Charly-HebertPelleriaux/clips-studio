/**
 * Banc du volume harmonisé (hors site) : compare objectivement le son des clips AVEC et SANS
 * normalisation, avec un mesureur indépendant (filtre ebur128 de ffmpeg, EBU R128 / BS.1770).
 *
 *   npx tsx bench/audio-level/compare.ts public/samples/test-parole.mp4.mp4@20 autre.mp4@0:30 …
 *
 * Chaque argument : fichier@début[:durée] (durée par défaut 40 s). Demande ffmpeg dans le PATH.
 * Même chaîne que l'export : mesure (lib/audio/level.ts, avec l'analyse des silences), gain fixe
 * et correction lente, limiteur (lib/audio/limiter.ts) ; le résultat est aussi encodé en AAC
 * (comme l'export) pour mesurer la crête vraie réelle. Résultats : bench/audio-level/resultats.json.
 * Avec ECOUTE=dossier, chaque clip est aussi gardé avant / après (fichiers .m4a) pour l'écouter.
 */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { LevelMeter, levelGainAt, LIMIT_DB, planGain, summarizeLevel, TARGET_LUFS } from "../../src/lib/audio/level";
import { applyGain, createTimedLimiter } from "../../src/lib/audio/limiter";
import { analyzeFrames } from "../../src/lib/speech/acoustics";
import { measureFrames, mixToMono } from "../../src/lib/speech/dsp";

const MARGIN = 1.5;

interface R128 {
  I: number;
  LRA: number;
  TP: number;
}

function measureText(args: string[]): R128 {
  const r = spawnSync("ffmpeg", ["-hide_banner", "-nostats", ...args, "-af", "ebur128=peak=true", "-f", "null", "-"], { encoding: "utf8", maxBuffer: 1 << 26 });
  return parse(String(r.stderr));
}

function parse(text: string): R128 {
  const summary = text.slice(text.lastIndexOf("Summary:"));
  const num = (re: RegExp) => Number(summary.match(re)?.[1] ?? NaN);
  return { I: num(/I:\s+(-?[\d.]+|-inf) LUFS/), LRA: num(/LRA:\s+(-?[\d.]+) LU/), TP: num(/Peak:\s+(-?[\d.]+|-inf) dBFS/) };
}

function probe(file: string): { rate: number; channels: number } {
  const out = execFileSync("ffprobe", ["-v", "error", "-select_streams", "a:0", "-show_entries", "stream=sample_rate,channels", "-of", "csv=p=0", file], { encoding: "utf8" }).trim();
  const [rate, channels] = out.split(",").map(Number);
  return { rate, channels };
}

function decode(file: string, start: number, dur: number, rate: number, channels: number): Float32Array[] {
  const raw = execFileSync("ffmpeg", ["-v", "error", "-ss", String(start), "-t", String(dur), "-i", file, "-vn", "-f", "f32le", "-acodec", "pcm_f32le", "-ar", String(rate), "-ac", String(channels), "-"], { maxBuffer: 1 << 30 });
  const all = new Float32Array(raw.buffer, raw.byteOffset, raw.byteLength / 4);
  const n = Math.floor(all.length / channels);
  return Array.from({ length: channels }, (_, c) => {
    const p = new Float32Array(n);
    for (let i = 0; i < n; i++) p[i] = all[i * channels + c];
    return p;
  });
}

function interleave(planes: Float32Array[]): Buffer {
  const n = planes[0].length;
  const c = planes.length;
  const out = new Float32Array(n * c);
  for (let i = 0; i < n; i++) for (let k = 0; k < c; k++) out[i * c + k] = planes[k][i];
  return Buffer.from(out.buffer);
}

const tmp = mkdtempSync(join(tmpdir(), "level-"));
const rows: Record<string, unknown>[] = [];
try {
  for (const arg of process.argv.slice(2)) {
    const [file, when = "0"] = arg.split("@");
    const [s, d] = when.split(":").map(Number);
    const start = s;
    const dur = d || 40;
    const { rate, channels } = probe(file);
    if (!rate) {
      console.log(`${arg} : pas de son`);
      continue;
    }
    // Comme l'analyse du site : marge de 1,5 s de chaque côté.
    const from = Math.max(0, start - MARGIN);
    const planes = decode(file, from, dur + (start - from) + MARGIN, rate, channels);
    const t0 = from;
    const clipEnd = start + dur;

    // Analyse des silences (déjà faite par le site pour chaque clip), puis la mesure ajoutée.
    const mono = mixToMono(planes);
    const analysis = analyzeFrames(measureFrames(mono, rate, t0));
    const begun = performance.now();
    const meter = new LevelMeter(start, clipEnd);
    // Par morceaux de 1024 échantillons, comme le décodeur du navigateur.
    for (let i = 0; i < planes[0].length; i += 1024) planes.forEach((p, c) => meter.add(c, t0 + i / rate, p.subarray(i, i + 1024), Math.min(1024, p.length - i), rate));
    const m = summarizeLevel(meter.result(), analysis, [start, clipEnd]);
    // Variante du banc : sans la correction lente (NO_RIDE=1), pour mesurer son effet seul.
    if (process.env.NO_RIDE) m.ride = [];
    const measureMs = performance.now() - begun;
    const plan = planGain(m);

    // Clip seul (sans marges), avant et après.
    const a = Math.round((start - t0) * rate);
    const b = Math.min(planes[0].length, Math.round((clipEnd - t0) * rate));
    const before = planes.map((p) => p.slice(a, b));
    const after = before.map((p) => p.slice());
    const chainBegun = performance.now();
    const limiter = createTimedLimiter(rate, channels);
    const outChunks: Float32Array[][] = [];
    const CH = 1024;
    for (let i = 0; i < after[0].length; i += CH) {
      const chunk = after.map((p) => p.slice(i, i + CH));
      const tA = start + i / rate;
      const tB = start + (i + chunk[0].length) / rate;
      applyGain(chunk, 10 ** (levelGainAt(m, plan, tA) / 20), 10 ** (levelGainAt(m, plan, tB) / 20));
      for (const o of limiter.push(tA, chunk)) outChunks.push(o.planes);
    }
    for (const o of limiter.flush()) outChunks.push(o.planes);
    const chainMs = performance.now() - chainBegun;
    const processed = after.map((_, c) => {
      const n = outChunks.reduce((s, o) => s + o[c].length, 0);
      const p = new Float32Array(n);
      let at = 0;
      for (const o of outChunks) {
        p.set(o[c], at);
        at += o[c].length;
      }
      return p;
    });

    const fIn = join(tmp, "in.f32");
    const fOut = join(tmp, "out.f32");
    const fAac = join(tmp, "out.m4a");
    writeFileSync(fIn, interleave(before));
    writeFileSync(fOut, interleave(processed));
    const raw = ["-f", "f32le", "-ar", String(rate), "-ac", String(channels), "-i"];
    execFileSync("ffmpeg", ["-v", "error", "-y", ...raw, fOut, "-c:a", "aac", "-b:a", "192k", fAac]);
    // ECOUTE=dossier : garde le clip avant / après (AAC) pour comparer à l'oreille.
    if (process.env.ECOUTE) {
      const stem = join(process.env.ECOUTE, `${file.split("/").pop()!.replace(/\..*$/, "")}@${start}`);
      execFileSync("ffmpeg", ["-v", "error", "-y", ...raw, fIn, "-c:a", "aac", "-b:a", "192k", `${stem}-avant.m4a`]);
      execFileSync("ffmpeg", ["-v", "error", "-y", "-i", fAac, "-c", "copy", `${stem}-apres.m4a`]);
    }
    const rIn = measureText([...raw, fIn]);
    const rOut = measureText([...raw, fOut]);
    const rAac = measureText(["-i", fAac]);
    const st = limiter.stats();
    // Contrôles : aucun échantillon au-dessus du plafond, aucun échantillon perdu ou ajouté.
    const ceiling = 10 ** (LIMIT_DB / 20) + 1e-6;
    const over = processed.reduce((s, p) => s + p.filter((x) => Math.abs(x) > ceiling).length, 0);
    const row = {
      clip: `${file.split("/").pop()}@${start}`,
      channels,
      rate,
      ours: { lufs: m.lufs, basis: m.basis, noise: m.noise, peak95: m.peak95, peakMax: m.peakMax, lra: m.lra, ridePoints: m.ride.length },
      plan,
      before: rIn,
      after: rOut,
      afterAac: rAac,
      noiseAfter: Math.round((m.noise + plan.gain) * 10) / 10,
      limitedPct: Math.round((st.limited / Math.max(1, st.total)) * 10000) / 100,
      heavyPct: Math.round((st.heavy / Math.max(1, st.total)) * 10000) / 100,
      maxReduction: Math.round(st.maxReduction * 10) / 10,
      ms: { measure: Math.round(measureMs), chain: Math.round(chainMs), seconds: dur },
      samples: { in: before[0].length, out: processed[0].length, over },
    };
    rows.push(row);
    console.log(
      `${row.clip.padEnd(30)} ${String(channels)}ch  mesure ${m.lufs} (${m.basis}) vs ffmpeg ${rIn.I} | gain ${plan.gain} ${plan.limitedBy ?? ""} | après ${rOut.I} LUFS (AAC ${rAac.I}) LRA ${rIn.LRA}→${rOut.LRA} TP ${rIn.TP}→${rOut.TP} (AAC ${rAac.TP}) | ride ${m.ride.length} | bruit ${m.noise}→${row.noiseAfter} | limité ${row.limitedPct}% (>1 dB ${row.heavyPct}%) max ${row.maxReduction} dB | ${row.ms.measure}+${row.ms.chain} ms | éch. ${row.samples.in}→${row.samples.out} au-dessus ${over}`,
    );
  }
} finally {
  rmSync(tmp, { recursive: true, force: true });
}

// Écart entre clips (le but : un volume homogène d'un clip à l'autre).
const usable = rows.filter((r) => Number.isFinite((r.before as R128).I) && (r.plan as { limitedBy: string | null }).limitedBy !== "quiet");
const spread = (key: "before" | "after") => {
  const v = usable.map((r) => (r[key] as R128).I);
  const mean = v.reduce((s, x) => s + x, 0) / v.length;
  return { min: Math.min(...v), max: Math.max(...v), sd: Math.round(Math.sqrt(v.reduce((s, x) => s + (x - mean) ** 2, 0) / v.length) * 100) / 100, offTarget: Math.round((v.reduce((s, x) => s + Math.abs(x - TARGET_LUFS), 0) / v.length) * 100) / 100 };
};
const summary = { clips: usable.length, before: spread("before"), after: spread("after") };
console.log(JSON.stringify(summary));
writeFileSync(join(process.cwd(), "bench", "audio-level", "resultats.json"), JSON.stringify({ date: new Date().toISOString(), summary, rows }, null, 2));
