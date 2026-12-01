"use client";

/**
 * Banc de validation de l'analyse visuelle : AVANT / APRÈS, à l'aveugle (méthode : lib/ai/visual-bench.ts).
 *
 * Sur une vidéo DÉJÀ analysée dans ce navigateur (transcription gardée : rien n'est retranscrit) :
 * 1. A : sélection du moteur habituel (fonction « analyze ») ;
 * 2. analyse visuelle des candidats (fonction « vision ») : coût et temps mesurés ;
 * 3. B : même sélection avec les indices visuels ;
 * 4. tous les clips réunis, mélangés, à noter de 1 à 5 sans savoir d'où ils viennent ;
 * 5. résultats : note moyenne, précision@k, nDCG@k, clips communs, coût et temps ; synthèse par
 *    catégorie (podcast, gaming, live, interview, éducatif), copiable en tableau.
 * Coût d'un essai : 2 analyses et 1 analyse visuelle de l'offre du compte connecté (compte
 * développeur conseillé). Garde-fou serveur : 30 analyses par 24 h → 2 vidéos par catégorie au plus par jour.
 * Les rapports restent dans ce navigateur (localStorage). Rien d'autre n'est envoyé.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { button } from "@/components/ui/button";
import type { Moment } from "@/lib/ai/moments";
import {
  BENCH_CATEGORIES,
  CATEGORY_NAMES,
  overlapShare,
  poolClips,
  selectionMetrics,
  summarize,
  summaryMarkdown,
  type BenchCategory,
  type BenchClip,
  type BenchReport,
  type PooledClip,
} from "@/lib/ai/visual-bench";

const STORE = "clips-studio:visual-bench";
const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const usd = (v: number | null | undefined) => (v === null || v === undefined ? "—" : `${v.toFixed(4).replace(".", ",")} $`);
const sec = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;

function readReports(): BenchReport[] {
  try {
    const v = JSON.parse(localStorage.getItem(STORE) ?? "[]");
    return Array.isArray(v) ? v : [];
  } catch {
    return [];
  }
}
function writeReports(list: BenchReport[]) {
  try {
    localStorage.setItem(STORE, JSON.stringify(list.slice(-60)));
  } catch {
    // Stockage indisponible : les rapports restent affichés pour cette visite.
  }
}

const clipOf = (m: Moment): BenchClip => ({ start: m.start, end: m.end, score: m.score, title: m.title });

interface Run {
  file: File;
  url: string;
  report: BenchReport;
  pool: PooledClip[];
  ratings: (number | null)[];
}

async function runBench(file: File, category: BenchCategory, onStep: (s: string) => void): Promise<Omit<Run, "url" | "ratings">> {
  const [{ probeVideo }, { loadTranscript, transcriptKey }, moments, visual, { fitLength }, { CLIP_SECONDS }, { fitMoments }, { getSupabase }, offerLib] =
    await Promise.all([
      import("@/lib/video/probe"),
      import("@/lib/storage/transcripts"),
      import("@/lib/ai/moments"),
      import("@/lib/ai/visual-analysis"),
      import("@/lib/ai/sound-moments"),
      import("@/lib/edit-plan"),
      import("@/lib/journey"),
      import("@/lib/auth/client"),
      import("@/lib/offer"),
    ]);
  onStep("Lecture de la vidéo…");
  const info = await probeVideo(file);
  const transcript = await loadTranscript(transcriptKey(file, info.duration));
  if (!transcript?.words.length) throw new Error("Transcription absente : analysez d'abord cette vidéo dans l'application (page Résultats), puis revenez ici.");
  const { data } = (await getSupabase()?.rpc("mon_offre")) ?? { data: null };
  const row = (data as Record<string, unknown>[] | null)?.[0];
  const offer = row ? offerLib.offerFromRow(row) : null;
  if (!offer || !offerLib.visualAllowed(offer)) throw new Error("Compte Pro, Ultra ou développeur connecté requis (et migration de l'analyse visuelle appliquée).");
  const duration = info.duration;
  const length = fitLength(CLIP_SECONDS, duration);
  const count = moments.momentCount(duration, length);
  const common = {
    duration,
    language: transcript.language,
    length,
    loudness: transcript.loudness,
    sounds: transcript.sounds,
    reactions: transcript.reactions,
  };

  onStep("A : sélection habituelle…");
  let t0 = performance.now();
  const a = await moments.findMoments(transcript.words, common);
  const analyzeMsA = performance.now() - t0;
  const clipsA = fitMoments(a.moments, duration, transcript.words, CLIP_SECONDS);

  onStep("Analyse visuelle des candidats…");
  const candidates = moments.candidatePayload(transcript.words, length, count, transcript.loudness, transcript.sounds, transcript.reactions);
  const run = await visual.runVisualAnalysis({
    file,
    candidates,
    words: transcript.words,
    duration,
    language: transcript.language,
    tier: offerLib.visualTier(offer),
    sounds: transcript.sounds,
    reactions: transcript.reactions,
    cached: null, // toujours un vrai appel : on mesure le coût réel
  });

  onStep("B : sélection avec l'analyse visuelle…");
  t0 = performance.now();
  const b = await moments.findMoments(transcript.words, { ...common, ...(run.track ? { visual: run.track } : {}) });
  const analyzeMsB = performance.now() - t0;
  const clipsB = fitMoments(b.moments, duration, transcript.words, CLIP_SECONDS);

  const report: BenchReport = {
    version: 1,
    at: new Date().toISOString(),
    category,
    video: { name: file.name, duration: Math.round(duration) },
    k: count,
    a: { clips: clipsA.map(clipOf), analyzeMs: Math.round(analyzeMsA), costUsd: a.usage?.costUsd ?? null },
    b: { clips: clipsB.map(clipOf), analyzeMs: Math.round(analyzeMsB), costUsd: b.usage?.costUsd ?? null, visualBonus: clipsB.map((m) => m.visualBonus ?? 0) },
    vision: {
      model: run.usage?.model ?? null,
      candidates: run.stats.planned,
      images: run.stats.frames,
      bytes: run.stats.bytes,
      imageTokens: run.usage?.imageTokens ?? null,
      costUsd: run.usage?.costUsd ?? null,
      extractMs: run.stats.extractMs,
      callMs: run.stats.callMs,
    },
    ratings: [],
    metrics: null,
  };
  const pool = poolClips(report.a.clips, report.b.clips, Date.now() % 100_000);
  return { file, report, pool };
}

export default function VisualLab() {
  const [category, setCategory] = useState<BenchCategory>("podcast");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [run, setRun] = useState<Run | null>(null);
  const [reports, setReports] = useState<BenchReport[]>([]);
  const [revealed, setRevealed] = useState(false);
  const [copied, setCopied] = useState<string | null>(null);
  const video = useRef<HTMLVideoElement>(null);
  const stopAt = useRef<number | null>(null);

  useEffect(() => setReports(readReports()), []);
  useEffect(() => () => {
    if (run) URL.revokeObjectURL(run.url);
  }, [run]);

  const start = async (file: File) => {
    setError(null);
    setRevealed(false);
    setRun(null);
    try {
      const r = await runBench(file, category, setBusy);
      setRun({ ...r, url: URL.createObjectURL(file), ratings: r.pool.map(() => null) });
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(null);
    }
  };

  const play = (c: PooledClip) => {
    const v = video.current;
    if (!v) return;
    stopAt.current = c.end;
    v.currentTime = c.start;
    void v.play();
  };

  const rate = (i: number, value: number) => {
    if (!run) return;
    const ratings = run.ratings.map((r, k) => (k === i ? value : r));
    setRun({ ...run, ratings });
  };

  const allRated = Boolean(run && run.ratings.every((r) => r !== null));
  const metrics = useMemo(() => {
    if (!run || !allRated) return null;
    const k = run.report.k;
    return {
      A: selectionMetrics(run.pool, run.ratings, "A", k),
      B: selectionMetrics(run.pool, run.ratings, "B", k),
      overlap: overlapShare(run.report.a.clips, run.report.b.clips),
    };
  }, [run, allRated]);

  const save = () => {
    if (!run || !metrics) return;
    const report: BenchReport = {
      ...run.report,
      ratings: run.pool.map((p, i) => ({ start: p.start, end: p.end, rankA: p.rankA, rankB: p.rankB, rating: run.ratings[i] })),
      metrics,
    };
    const list = [...reports, report];
    writeReports(list);
    setReports(list);
    setRevealed(true);
  };

  const summary = summarize(reports);
  const copy = (text: string, what: string) =>
    navigator.clipboard.writeText(text).then(
      () => setCopied(what),
      () => setCopied(null),
    );

  return (
    <section className="mt-10" data-testid="visual-lab">
      <h2 className="font-display text-heading-sm font-semibold tracking-tight">Analyse visuelle : avant / après</h2>
      <p className="mt-1 text-body text-muted">
        Sur une vidéo déjà analysée dans ce navigateur : sélection habituelle (A), analyse visuelle, puis sélection avec elle (B).
        Notez ensuite chaque clip de 1 à 5 sans savoir d&apos;où il vient. Un essai utilise 2 analyses et 1 analyse visuelle
        du compte connecté (30 analyses par 24 h au plus : 2 vidéos par catégorie et par jour).
      </p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <label className="text-body text-muted" htmlFor="visual-lab-category">
          Catégorie
        </label>
        <select
          id="visual-lab-category"
          value={category}
          onChange={(e) => setCategory(e.target.value as BenchCategory)}
          disabled={Boolean(busy)}
          className="h-9 rounded-control border border-line bg-surface px-2 text-body"
        >
          {BENCH_CATEGORIES.map((c) => (
            <option key={c} value={c}>
              {CATEGORY_NAMES[c]}
            </option>
          ))}
        </select>
        <label className={button("primary", "sm", busy ? "pointer-events-none opacity-50" : "cursor-pointer")}>
          Choisir la vidéo…
          <input
            type="file"
            accept="video/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) void start(f);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {busy && <p className="mt-3 text-body text-muted">{busy}</p>}
      {error && <p className="mt-3 text-body text-danger">{error}</p>}

      {run && (
        <div className="mt-5">
          <p className="text-ui text-muted">
            {run.report.video.name} · {fmt(run.report.video.duration)} · analyse visuelle : {run.report.vision.candidates} passages,{" "}
            {run.report.vision.images} images ({Math.round(run.report.vision.bytes / 1024)} Ko), {usd(run.report.vision.costUsd)}, extraction{" "}
            {sec(run.report.vision.extractMs)}, appel {sec(run.report.vision.callMs)} · analyse A {sec(run.report.a.analyzeMs)} ({usd(run.report.a.costUsd)}), B{" "}
            {sec(run.report.b.analyzeMs)} ({usd(run.report.b.costUsd)})
          </p>
          <video
            ref={video}
            src={run.url}
            controls
            className="mt-3 max-h-72 w-full rounded-field bg-black"
            onTimeUpdate={(e) => {
              if (stopAt.current !== null && e.currentTarget.currentTime >= stopAt.current) {
                e.currentTarget.pause();
                stopAt.current = null;
              }
            }}
          />
          <table className="mt-4 w-full text-left text-ui">
            <thead>
              <tr className="border-b border-line text-subtle">
                <th className="py-1.5 pr-3">Clip</th>
                <th className="py-1.5 pr-3">Passage</th>
                <th className="py-1.5 pr-3">Note (1 à 5)</th>
                {revealed && <th className="py-1.5">Origine</th>}
              </tr>
            </thead>
            <tbody>
              {run.pool.map((c, i) => (
                <tr key={`${c.start}-${c.end}`} className="border-b border-line align-middle">
                  <td className="py-1.5 pr-3">
                    <button type="button" onClick={() => play(c)} className={button("secondary", "sm")}>
                      Lire {i + 1}
                    </button>
                  </td>
                  <td className="py-1.5 pr-3 tabular-nums text-muted">
                    {fmt(c.start)} – {fmt(c.end)}
                    {revealed && <span className="ml-2 text-fg">{c.title}</span>}
                  </td>
                  <td className="py-1.5 pr-3">
                    <span className="inline-flex gap-1">
                      {[1, 2, 3, 4, 5].map((v) => (
                        <button
                          key={v}
                          type="button"
                          aria-pressed={run.ratings[i] === v}
                          onClick={() => rate(i, v)}
                          className={`h-7 w-7 rounded-control border text-caption ${run.ratings[i] === v ? "border-accent bg-accent text-on-accent" : "border-line hover:border-fg/30"}`}
                        >
                          {v}
                        </button>
                      ))}
                    </span>
                  </td>
                  {revealed && (
                    <td className="py-1.5 text-muted">
                      {c.rankA !== null ? `A n°${c.rankA + 1}` : ""}
                      {c.rankA !== null && c.rankB !== null ? " · " : ""}
                      {c.rankB !== null ? `B n°${c.rankB + 1}` : ""}
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
          {!revealed && (
            <button type="button" disabled={!allRated} onClick={save} className={button("primary", "sm", "mt-4")}>
              {allRated ? "Enregistrer et révéler" : "Notez tous les clips"}
            </button>
          )}
          {revealed && metrics && (
            <p className="mt-4 text-body">
              Top {run.report.k} — note moyenne A {metrics.A.meanAtK.toFixed(2)} → B {metrics.B.meanAtK.toFixed(2)} · précision A{" "}
              {Math.round(metrics.A.precisionAtK * 100)} % → B {Math.round(metrics.B.precisionAtK * 100)} % · nDCG A {metrics.A.ndcgAtK.toFixed(2)} → B{" "}
              {metrics.B.ndcgAtK.toFixed(2)} · clips communs {Math.round(metrics.overlap * 100)} %
            </p>
          )}
        </div>
      )}

      {summary.length > 0 && (
        <div className="mt-6">
          <h3 className="text-body font-semibold">Synthèse ({reports.filter((r) => r.metrics).length} vidéos notées)</h3>
          <pre className="mt-2 overflow-x-auto rounded-field border border-line bg-raised/60 p-3 text-caption text-muted">{summaryMarkdown(summary)}</pre>
          <div className="mt-2 flex flex-wrap gap-2">
            <button type="button" onClick={() => copy(summaryMarkdown(summary), "table")} className={button("secondary", "sm")}>
              {copied === "table" ? "Tableau copié" : "Copier le tableau"}
            </button>
            <button type="button" onClick={() => copy(JSON.stringify(reports, null, 1), "json")} className={button("secondary", "sm")}>
              {copied === "json" ? "Rapports copiés" : "Copier les rapports (JSON)"}
            </button>
            <button
              type="button"
              onClick={() => {
                writeReports([]);
                setReports([]);
              }}
              className={button("ghost", "sm")}
            >
              Effacer les rapports
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
