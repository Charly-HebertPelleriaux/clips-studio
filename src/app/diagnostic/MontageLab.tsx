"use client";

/**
 * Banc d'essai du montage automatique : sur un même passage d'une vidéo, compare côte à côte
 * le montage choisi par le moteur et chacune des compositions possibles, au même instant,
 * avec les mesures et la note de chaque composition. Tout est calculé dans le navigateur.
 */
import { useEffect, useRef, useState } from "react";
import { button } from "@/components/ui/button";
import { isCamMode, type Composition, type CompositionMode, type CompositionSegment, type SceneSensitivity } from "@/lib/edit-plan";
import { camShareOf } from "@/lib/montage/geometry";
import { MODES, viewsAt } from "@/lib/montage/decide";
import { autoMontage, type MontageResult } from "@/lib/montage/engine";
import { scenesOf } from "@/lib/montage/structure";
import { KIND_LABELS, MODE_LABELS } from "@/lib/montage/labels";
import { createScratch, drawComposition, videoDraw, type Scratch } from "@/lib/montage/render";
import { formatTime } from "@/lib/time";
import { exportClip } from "@/lib/video/export-clip";
import { drawOverlays, loadOverlayFont } from "@/lib/video/overlays";
import { createClip, EXPORT_RESOLUTION, MONTAGE_ENGINE, type Clip } from "@/lib/edit-plan";

const W = 216;
const H = 384;
/** L'export de test n'existe qu'en développement (l'export est réservé aux comptes). */
const DEV = process.env.NODE_ENV !== "production";

/**
 * Extrait de test : la composition, et (au choix) une accroche et des sous-titres de test, pour
 * vérifier leur placement et comparer l'aperçu à l'export.
 */
function testClip(start: number, end: number, composition: Composition, overlays: boolean): Clip {
  const clip: Clip = { ...createClip(start, end, "9:16"), composition };
  if (!overlays) return clip;
  return {
    ...clip,
    hook: { text: "Il ne s'attendait pas du tout à ça", duration: null },
    subtitles: {
      style: "karaoke",
      cues: [{ start, end, text: "regardez bien ce qui va se passer maintenant" }],
    },
  };
}

/** Composition d'un seul plan, avec les cadres que le moteur aurait utilisés à cet instant. */
function single(result: MontageResult, mode: CompositionMode, t: number): Composition | null {
  const traits = result.traits;
  if (!traits) return null;
  const m = traits.moments.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), traits.moments[0]);
  const v = m && viewsAt(m, traits)[mode];
  if (!v) return null;
  const seg: CompositionSegment = {
    start: 0,
    end: Number.MAX_SAFE_INTEGER,
    mode,
    main: isCamMode(mode) ? v.parts[1].rect : v.parts[0].rect,
    cam: isCamMode(mode) ? v.parts[0].rect : undefined,
    camShare: isCamMode(mode) ? camShareOf(mode) : undefined,
    reason: "",
  };
  return { version: 1, kind: traits.kind, segments: [seg], auto: true, engine: MONTAGE_ENGINE };
}

export default function MontageLab() {
  const [file, setFile] = useState<File | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [range, setRange] = useState({ start: 0, end: 20 });
  const [result, setResult] = useState<MontageResult | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [exported, setExported] = useState<{ url: string; name: string } | null>(null);
  const [overlays, setOverlays] = useState(DEV);
  const [family, setFamily] = useState<string | null>(null);
  const [sensitivity, setSensitivity] = useState<SceneSensitivity>("balanced");
  useEffect(() => {
    loadOverlayFont().then(setFamily);
  }, []);
  const videoRef = useRef<HTMLVideoElement>(null);
  const canvases = useRef<(HTMLCanvasElement | null)[]>([]);
  const scratch = useRef<Scratch | null>(null);

  // Développement : moteur accessible depuis la console (essais de calculs partagés et d'annulation).
  useEffect(() => {
    if (DEV) (window as unknown as { __autoMontage?: typeof autoMontage }).__autoMontage = autoMontage;  }, []);

  useEffect(() => {
    if (!file) return;
    const u = URL.createObjectURL(file);
    setUrl(u);
    return () => URL.revokeObjectURL(u);
  }, [file]);

  const analyzeNow = async () => {
    if (!file) return;
    setStatus("Analyse… 0 %");
    setResult(null);
    try {
      const r = await autoMontage(file, range.start, range.end, {
        fresh: true,
        sensitivity,
        onProgress: (p) => setStatus(`Analyse… ${Math.round(p * 100)} %`),
      });
      setResult(r);
      // Développement : résultat complet consultable dans la console (window.__montage).
      if (DEV) (window as unknown as { __montage?: MontageResult }).__montage = r;
      setT(range.start);
      setStatus(null);
      if (videoRef.current) videoRef.current.currentTime = range.start;
    } catch (e) {
      console.error(e);
      setStatus(`Échec : ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  // Dessin des 5 aperçus au même instant.
  const draw = () => {
    const v = videoRef.current;
    if (!v || !result || v.readyState < 2) return;
    scratch.current ??= createScratch(W, H);
    const now = Math.min(Math.max(v.currentTime, range.start), range.end);
    const comps = [result.composition, ...MODES.map((mode) => single(result, mode, now))];
    comps.forEach((c, i) => {
      const ctx = canvases.current[i]?.getContext("2d");
      if (!ctx) return;
      ctx.fillStyle = "#111";
      ctx.fillRect(0, 0, W, H);
      if (c) drawComposition(ctx, W, H, videoDraw(v), v.videoWidth, v.videoHeight, c, now, scratch.current);
      // Montage choisi : accroche et sous-titres, dessinés comme à l'export.
      if (i === 0 && c && overlays && family) drawOverlays(ctx, W, H, testClip(range.start, range.end, c, true), now, family);
    });
  };
  const drawRef = useRef(draw);
  drawRef.current = draw;
  useEffect(() => drawRef.current(), [t, result, overlays, family]);
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      const v = videoRef.current;
      if (v) {
        if (v.currentTime >= range.end) v.pause();
        setT(v.currentTime);
      }
      drawRef.current();
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, range.end]);

  const step = result?.steps?.reduce((a, b) => (Math.abs(b.t - t) < Math.abs(a.t - t) ? b : a), result.steps[0]);
  const exportTest = async () => {
    if (!file || !result) return;
    setStatus("Export 1080p… 0 %");
    try {
      const clip = testClip(range.start, range.end, result.composition, overlays);
      const r = await exportClip({
        file,
        clip,
        clipNumber: 1,
        resolution: EXPORT_RESOLUTION,
        onProgress: (p) => setStatus(`Export 1080p… ${Math.round(p * 100)} %`),
      });
      setExported((old) => {
        if (old) URL.revokeObjectURL(old.url);
        return { url: URL.createObjectURL(r.blob), name: r.fileName };
      });
      setStatus(`Exporté : ${r.width} × ${r.height}, ${(r.blob.size / 1e6).toFixed(1)} Mo, ${r.seconds.toFixed(1)} s`);
    } catch (e) {
      console.error(e);
      setStatus(`Échec de l'export : ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <section className="mt-12 border-t border-line pt-8" aria-labelledby="montage-lab">
      <h2 id="montage-lab" className="font-display text-heading-sm font-semibold tracking-tight">
        Montage automatique : banc d&apos;essai
      </h2>
      <p className="mt-1 text-body text-muted">
        Compare, sur le même passage, le montage choisi et chaque composition possible, avec leurs mesures.
      </p>
      <div className="mt-4 flex flex-wrap items-end gap-3 text-ui">
        <label className="flex flex-col gap-1">
          Vidéo
          <input
            type="file"
            accept="video/*"
            data-testid="montage-file"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-caption"
          />
        </label>
        <label className="flex flex-col gap-1">
          Début (s)
          <input
            type="number"
            value={range.start}
            min={0}
            onChange={(e) => setRange((r) => ({ ...r, start: Number(e.target.value) }))}
            className="h-9 w-24 rounded-control border border-line bg-raised/60 px-2"
          />
        </label>
        <label className="flex flex-col gap-1">
          Fin (s)
          <input
            type="number"
            value={range.end}
            min={1}
            onChange={(e) => setRange((r) => ({ ...r, end: Number(e.target.value) }))}
            className="h-9 w-24 rounded-control border border-line bg-raised/60 px-2"
          />
        </label>
        <label className="flex items-center gap-1.5 text-caption text-muted">
          Sensibilité
          <select
            value={sensitivity}
            onChange={(e) => setSensitivity(e.target.value as SceneSensitivity)}
            className="h-8 rounded-control border border-line bg-raised/60 px-2 text-caption text-fg"
            data-testid="montage-sensitivity"
          >
            <option value="low">Faible</option>
            <option value="balanced">Équilibrée</option>
            <option value="high">Élevée</option>
          </select>
        </label>
        <button type="button" disabled={!file} onClick={() => void analyzeNow()} className={button("primary", "md")}>
          Analyser
        </button>
        {DEV && result && (
          <button type="button" onClick={() => void exportTest()} className={button("secondary", "md")}>
            Exporter en 1080p (test)
          </button>
        )}
        {DEV && (
          <label className="flex items-center gap-1.5 text-caption text-muted">
            <input type="checkbox" checked={overlays} onChange={(e) => setOverlays(e.target.checked)} data-testid="montage-overlays" />
            Accroche et sous-titres de test
          </label>
        )}
      </div>
      {status && (
        <p className="mt-3 text-ui text-muted" data-testid="montage-status">
          {status}
        </p>
      )}

      {exported && (
        <div className="mt-3 flex items-start gap-3">
          <video src={exported.url} controls playsInline data-testid="montage-export" className="h-80 rounded-control bg-black" />
          <a href={exported.url} download={exported.name} className={button("secondary", "sm")}>
            Télécharger
          </a>
        </div>
      )}

      {url && (
        <video
          ref={videoRef}
          src={url}
          playsInline
          preload="auto"
          className="hidden"
          onPlay={() => setPlaying(true)}
          onPause={() => setPlaying(false)}
          onSeeked={() => drawRef.current()}
          onLoadedData={() => drawRef.current()}
        />
      )}

      {result && (
        <div className="mt-5 space-y-4" data-testid="montage-result">
          <p className="text-ui">
            <strong>{KIND_LABELS[result.kind]}</strong>
            {result.traits?.cam && (
              <span className="text-muted" data-testid="montage-cam">
                {" "}
                · webcam repérée ({[result.traits.cam.x, result.traits.cam.y, result.traits.cam.w, result.traits.cam.h].map((v) => Math.round(v * 100)).join(" / ")} %)
              </span>
            )}
            <span className="text-muted">
              {" "}
              · {result.composition.segments.length} scènes · {result.summary.switches} changements de cadrage · scène moyenne{" "}
              {result.summary.meanSegment.toFixed(1)} s · note moyenne {result.summary.meanScore.toFixed(2)} · analyse{" "}
              {result.seconds.toFixed(1)} s
            </span>
          </p>
          {result.composition.structure && (
            <div data-testid="montage-structure" className="space-y-1 text-caption tabular-nums text-muted">
              <p className="font-semibold text-fg">
                Découpage : {result.composition.structure.shots.length} plans · {scenesOf(result.composition.structure).length} scènes (
                {result.detection?.fps.toFixed(2)} i/s)
              </p>
              <ol className="space-y-0.5">
                {result.composition.structure.shots.map((s, i) => (
                  <li key={i} data-testid="montage-shot" data-start={s.start.toFixed(3)} data-kind={s.transition ?? "start"} data-scene={s.scene ? "1" : "0"}>
                    {s.scene ? <strong className="text-fg">Scène · </strong> : "  "}
                    Plan {i + 1} · {s.start.toFixed(3)} – {s.end.toFixed(3)} s · {s.transition ?? "début"}
                    {s.transitionStart !== undefined ? ` (${s.transitionStart.toFixed(2)} – ${s.transitionEnd?.toFixed(2)})` : ""} · confiance {Math.round(s.confidence * 100)} %
                    {s.scene && i > 0 ? ` · scène : ${s.scene.reason}` : ""}
                  </li>
                ))}
              </ol>
              {result.detection && result.detection.rejected.length > 0 && (
                <p>
                  Changements écartés :{" "}
                  {result.detection.rejected.map((r) => `${r.t.toFixed(2)} s (${r.reason})`).join(", ")}
                </p>
              )}
              {result.detection && result.detection.insets.length > 0 && (
                <p>Incrustations : {result.detection.insets.map((r) => `${r.t.toFixed(2)} s`).join(", ")}</p>
              )}
            </div>
          )}
          <ol className="space-y-0.5 text-caption tabular-nums text-muted">
            {result.composition.segments.map((s, i) => (
              <li key={i}>
                {formatTime(s.start, false)} – {formatTime(s.end, false)} · <span className="text-fg">{MODE_LABELS[s.mode].label}</span> ·{" "}
                {s.reason}
              </li>
            ))}
          </ol>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => {
                const v = videoRef.current;
                if (!v) return;
                if (v.paused) {
                  if (v.currentTime < range.start || v.currentTime >= range.end) v.currentTime = range.start;
                  void v.play();
                } else v.pause();
              }}
              className={button("secondary", "sm")}
            >
              {playing ? "Pause" : "Lire"}
            </button>
            <input
              type="range"
              min={range.start}
              max={range.end}
              step={0.1}
              value={t}
              onChange={(e) => {
                const v = Number(e.target.value);
                setT(v);
                if (videoRef.current) videoRef.current.currentTime = v;
              }}
              aria-label="Instant comparé"
              className="flex-1"
            />
            <span className="w-14 text-right text-caption tabular-nums text-muted">{formatTime(t, false)}</span>
          </div>

          <div className="grid grid-cols-5 gap-2">
            {["Montage choisi", ...MODES.map((m) => MODE_LABELS[m].label)].map((label, i) => (
              <figure key={label} className="space-y-1">
                <canvas
                  ref={(el) => {
                    canvases.current[i] = el;
                  }}
                  width={W}
                  height={H}
                  className={`w-full rounded-control bg-black ${i === 0 ? "ring-2 ring-accent" : "ring-1 ring-line"}`}
                />
                <figcaption className="text-center text-micro text-muted">{label}</figcaption>
              </figure>
            ))}
          </div>

          {step && (
            <table className="w-full text-left text-caption tabular-nums">
              <thead className="text-subtle">
                <tr>
                  <th className="py-1 font-medium">Composition à {formatTime(step.t, false)}</th>
                  {["visible", "taille visage", "rien de coupé", "netteté", "écran rempli", "moment", "note"].map((h) => (
                    <th key={h} className="py-1 font-medium">
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {MODES.map((mode) => {
                  const s = step.scores[mode];
                  return (
                    <tr key={mode} className={`border-t border-line ${step.chosen === mode ? "text-accent" : ""}`}>
                      <td className="py-1">{MODE_LABELS[mode].label}</td>
                      {s
                        ? [s.visible, s.size, s.safe, s.readable, s.fill, s.moment, s.score].map((x, k) => (
                            <td key={k} className="py-1">
                              {x.toFixed(2)}
                            </td>
                          ))
                        : [<td key="na" colSpan={7} className="py-1 text-subtle">impossible ici</td>]}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
          <p className="text-micro text-subtle">
            Mesures objectives (0 à 1) ; la note les pondère selon des hypothèses éditoriales réglables (MONTAGE.weights),
            sans prétendre prédire l&apos;algorithme de TikTok.
          </p>
        </div>
      )}
    </section>
  );
}
