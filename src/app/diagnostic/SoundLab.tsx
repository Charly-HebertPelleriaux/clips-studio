"use client";

/**
 * Banc d'essai de la reconnaissance des sons (YAMNet, MediaPipe, dans le navigateur).
 *
 * Mesure, sur une vidéo choisie :
 * - le surcoût réel : extraction du son seule (référence, mesurée avant et après) puis extraction
 *   avec reconnaissance des sons, dans les mêmes conditions ;
 * - le temps de chargement du modèle, le temps de calcul (dans le « worker », à côté de la page),
 *   l'attente ajoutée à la fin, le son laissé de côté ;
 * - les blocages de la page (tâches de plus de 50 ms) et la mémoire de la page (Chrome) ;
 * - les événements reconnus, et leur effet sur la sélection : au son (vidéo sans parole) et, si la
 *   vidéo a déjà été transcrite dans ce navigateur, sur le préclassement des passages parlés.
 * Rien n'est envoyé ; rien n'est enregistré. Lancé seulement sur demande.
 */
import { useState } from "react";
import { button } from "@/components/ui/button";
import type { SoundAnalysis, SoundTrack } from "@/lib/audio/sound-events";

type Line = { test: string; result: string };

/** Vidéos de mesure du projet (public/samples, en développement seulement). */
const SAMPLES = [
  ["test-parole.mp4", "Parole (podcast court)"],
  ["test-1h.mp4", "Parole, 1 h"],
  ["test-live.mp4", "Live"],
  ["test-live-scenes.mp4", "Live (scènes)"],
  ["test-sans-parole.mp4", "Sans parole"],
  ["test-telephone.mp4", "Téléphone"],
  ["demo.mp4", "Démonstration"],
] as const;

const fmt = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const sec = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
const heap = () => (performance as Performance & { memory?: { usedJSHeapSize: number } }).memory?.usedJSHeapSize;

/** Mesure une opération : durée, blocages de la page (tâches longues), mémoire de la page. */
async function timed<T>(fn: () => Promise<T>): Promise<{ value: T; ms: number; longTasks: number; longMs: number; heapMb?: number }> {
  let longTasks = 0;
  let longMs = 0;
  let observer: PerformanceObserver | null = null;
  try {
    observer = new PerformanceObserver((list) => {
      for (const e of list.getEntries()) {
        longTasks++;
        longMs += e.duration;
      }
    });
    observer.observe({ type: "longtask", buffered: false });
  } catch {
    observer = null;
  }
  const h0 = heap();
  const t0 = performance.now();
  const value = await fn();
  const ms = performance.now() - t0;
  await new Promise((r) => setTimeout(r, 50));
  observer?.disconnect();
  const h1 = heap();
  return { value, ms, longTasks, longMs, ...(h0 && h1 ? { heapMb: (h1 - h0) / 1e6 } : {}) };
}

async function run(file: File, compare: boolean, onLine: (l: Line) => void): Promise<{ track: SoundTrack | null; analysis: SoundAnalysis | null }> {
  const [{ extractAudioChunks }, { LoudnessMeter }, { measureAudio }, sounds, classifier, { probeVideo }] = await Promise.all([
    import("@/lib/video/extract-audio"),
    import("@/lib/video/loudness"),
    import("@/lib/ai/transcribe"),
    import("@/lib/audio/sound-events"),
    import("@/lib/audio/sound-classifier"),
    import("@/lib/video/probe"),
  ]);
  classifier.resetSoundClassifier();
  const info = await probeVideo(file);
  onLine({ test: "Vidéo", result: `${file.name} · ${fmt(info.duration)} · ${(file.size / 1e6).toFixed(0)} Mo` });
  onLine({ test: "Navigateur", result: `${navigator.userAgent.match(/(Chrome|Firefox|Safari|Edg)\/[\d.]+/g)?.join(" ") ?? navigator.userAgent} · ${navigator.hardwareConcurrency ?? "?"} cœurs` });
  onLine({ test: "Fichiers du classeur", result: (await classifier.soundFilesPresent()) ? "présents" : "ABSENTS (reconnaissance indisponible : repli sur le volume)" });

  const baseline = async () => {
    const meter = new LoudnessMeter();
    await extractAudioChunks(file, { meter });
    return meter.envelope();
  };
  const refs: number[] = [];
  if (compare) {
    const a = await timed(baseline);
    refs.push(a.ms);
    onLine({ test: "Référence 1 : extraction seule", result: `${sec(a.ms)} · blocages ${a.longTasks} (${Math.round(a.longMs)} ms)${a.heapMb !== undefined ? ` · mémoire page ${a.heapMb >= 0 ? "+" : ""}${a.heapMb.toFixed(0)} Mo` : ""}` });
  }
  const b = await timed(() => measureAudio(file));
  const track = b.value.sounds;
  onLine({ test: "Extraction + reconnaissance des sons", result: `${sec(b.ms)} · blocages ${b.longTasks} (${Math.round(b.longMs)} ms)${b.heapMb !== undefined ? ` · mémoire page ${b.heapMb >= 0 ? "+" : ""}${b.heapMb.toFixed(0)} Mo` : ""}` });
  if (compare) {
    const c = await timed(baseline);
    refs.push(c.ms);
    onLine({ test: "Référence 2 : extraction seule", result: `${sec(c.ms)} · blocages ${c.longTasks} (${Math.round(c.longMs)} ms)` });
    const ref = (refs[0] + refs[1]) / 2;
    onLine({ test: "Surcoût mesuré", result: `${b.ms - ref >= 0 ? "+" : ""}${sec(b.ms - ref)} (${Math.round(((b.ms - ref) / ref) * 100)} % de l'extraction seule, moyenne des deux références)` });
  }
  if (!track) {
    onLine({ test: "Reconnaissance des sons", result: `indisponible : ${classifier.soundClassifierUnavailable() ?? "raison inconnue"} → sélection au volume, comme avant` });
    return { track: null, analysis: null };
  }
  const s = track.stats!;
  onLine({ test: "Chargement du modèle", result: sec(s.loadMs) });
  onLine({
    test: "Calcul du modèle (worker)",
    result: `${sec(s.inferenceMs)} pour ${fmt(s.audioSeconds)} de son → ${Math.round(s.audioSeconds / Math.max(0.001, s.inferenceMs / 1000))} × plus rapide que le temps réel`,
  });
  onLine({ test: "Attente ajoutée en fin d'extraction", result: sec(s.waitMs) });
  onLine({ test: "Son laissé de côté", result: s.skippedSeconds ? `${s.skippedSeconds} s` : "aucun" });
  onLine({ test: "Piste gardée", result: `${track.other.length} trames · ${(JSON.stringify(track).length / 1024).toFixed(0)} Ko` });

  const analysis = sounds.analyzeSounds(track, b.value.loudness);
  const cov = Object.entries(analysis.coverage)
    .filter(([, v]) => (v ?? 0) >= 0.005)
    .map(([k, v]) => `${k} ${Math.round((v ?? 0) * 100)} %`)
    .join(" · ");
  onLine({ test: "Présence par famille", result: cov || "aucune famille entendue" });
  const counted = analysis.events.filter((e) => e.family !== "music");
  onLine({ test: "Événements", result: `${counted.length} (dont ${counted.filter((e) => e.ambient).length} d'ambiance)${analysis.musicBed ? " · fond musical permanent" : ""}` });
  for (const e of counted.slice(0, 40)) {
    onLine({
      test: `  ${fmt(e.peak)}`,
      result: `${sounds.familyName(e.family)}${e.label ? ` (${e.label})` : ""} · ${Math.round(e.score * 100)} % · ${(e.end - e.start).toFixed(1)} s${e.with?.length ? ` · avec ${e.with.map(sounds.familyName).join(", ")}` : ""}${e.ambient ? " · ambiance" : ""}`,
    });
  }
  if (counted.length > 40) onLine({ test: "  …", result: `${counted.length - 40} autres` });

  // Effet sur la sélection au son (vidéo sans parole).
  const [{ soundMoments, fitLength }, { momentCount }, { CLIP_SECONDS }] = await Promise.all([
    import("@/lib/ai/sound-moments"),
    import("@/lib/ai/moments"),
    import("@/lib/edit-plan"),
  ]);
  const length = fitLength(CLIP_SECONDS, info.duration);
  const count = momentCount(info.duration);
  const before = soundMoments(b.value.loudness, info.duration, length, count);
  const after = soundMoments(b.value.loudness, info.duration, length, count, track);
  const list = (m: typeof before) => m.map((x) => `${fmt(x.start)}–${fmt(x.end)} (${x.score})${x.soundEvent ? ` ${sounds.familyName(x.soundEvent)}` : ""}`).join(" · ") || "aucun";
  onLine({ test: "Sélection au son, avant", result: list(before) });
  onLine({ test: "Sélection au son, avec les sons", result: list(after) });

  // Effet sur le préclassement des passages parlés (si la vidéo a déjà été transcrite ici).
  const [{ loadTranscript, transcriptKey }, { preselect, describeMeasures }] = await Promise.all([
    import("@/lib/storage/transcripts"),
    import("@/lib/ai/editorial"),
  ]);
  const transcript = await loadTranscript(transcriptKey(file, info.duration)).catch(() => null);
  if (transcript?.words.length) {
    const loud = transcript.loudness ?? b.value.loudness;
    const without = preselect(transcript.words, CLIP_SECONDS, 8, loud);
    const withSounds = preselect(transcript.words, CLIP_SECONDS, 8, loud, track);
    onLine({ test: "Candidats parlés, avant", result: without.slice(0, 6).map((c) => `${fmt(c.start)} (${c.interest})`).join(" · ") });
    onLine({ test: "Candidats parlés, avec les sons", result: withSounds.slice(0, 6).map((c) => `${fmt(c.start)} (${c.interest})`).join(" · ") });
    for (const c of withSounds.filter((c) => c.measures.sounds?.cues.length).slice(0, 8)) {
      const lines = describeMeasures(c.measures).filter((l) => /rires|applaud|acclam|cris|surprise|jeu|foule|inhabituel|musique/.test(l));
      onLine({ test: `  ${fmt(c.start)}–${fmt(c.end)}`, result: `+${c.measures.sounds!.interest} · ${lines.join(" · ")}` });
    }
  } else {
    onLine({ test: "Candidats parlés", result: "vidéo pas encore transcrite dans ce navigateur (analysez-la une fois pour comparer)" });
  }
  return { track, analysis };
}

export default function SoundLab() {
  const [lines, setLines] = useState<Line[]>([]);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
  const [compare, setCompare] = useState(true);
  const [copied, setCopied] = useState(false);

  const start = (load: () => Promise<File>) => {
    setState("busy");
    setCopied(false);
    const acc: Line[] = [];
    const onLine = (l: Line) => {
      acc.push(l);
      setLines([...acc]);
    };
    load()
      .then((file) => run(file, compare, onLine))
      .then((r) => {
        (window as unknown as { __soundLab?: unknown }).__soundLab = { lines: acc, track: r.track, events: r.analysis?.events };
      })
      .catch((e) => onLine({ test: "Erreur", result: String((e as Error)?.message ?? e) }))
      .finally(() => setState("done"));
  };
  const sample = (name: string) => async () => {
    const res = await fetch(`/samples/${name}`);
    if (!res.ok) throw new Error(`/samples/${name} introuvable (vidéos de mesure : seulement avec npm run dev)`);
    return new File([await res.blob()], name, { type: "video/mp4" });
  };
  const report = lines.map((l) => `${l.test} : ${l.result}`).join("\n");

  return (
    <section className="mt-10" data-testid="sound-lab">
      <h2 className="font-display text-heading-sm font-semibold tracking-tight">Reconnaissance des sons : banc d&apos;essai</h2>
      <p className="mt-1 text-body text-muted">
        Rires, applaudissements, acclamations, musique… reconnus dans ce navigateur (modèle YAMNet). Mesure le surcoût réel et
        l&apos;effet sur la sélection des moments. Rien n&apos;est envoyé.
      </p>
      <label className="mt-3 flex items-center gap-2 text-body text-muted">
        <input type="checkbox" checked={compare} onChange={(e) => setCompare(e.target.checked)} />
        Comparer avec l&apos;extraction seule (deux passes de référence : plus long, plus précis)
      </label>
      <div className="mt-3 flex flex-wrap gap-2">
        {SAMPLES.map(([name, label]) => (
          <button key={name} type="button" disabled={state === "busy"} onClick={() => start(sample(name))} className={button("secondary", "sm")}>
            {label}
          </button>
        ))}
        <label className={button("secondary", "sm", state === "busy" ? "pointer-events-none opacity-50" : "cursor-pointer")}>
          Autre vidéo…
          <input
            type="file"
            accept="video/*"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) start(async () => f);
              e.target.value = "";
            }}
          />
        </label>
      </div>
      {state === "busy" && <p className="mt-3 text-body text-muted">Mesure en cours… (plusieurs passes sur le son de la vidéo)</p>}
      {lines.length > 0 && (
        <>
          <button
            type="button"
            disabled={state === "busy"}
            onClick={() => navigator.clipboard.writeText(report).then(() => setCopied(true), () => setCopied(false))}
            className={button("primary", "sm", "mt-4")}
          >
            {copied ? "Rapport copié" : "Copier le rapport"}
          </button>
          <table className="mt-4 w-full text-left text-ui" data-testid="sound-lab-results">
            <tbody>
              {lines.map((l, i) => (
                <tr key={`${l.test}-${i}`} className="border-b border-line align-top">
                  <td className="whitespace-pre py-1.5 pr-4 text-muted">{l.test}</td>
                  <td className="py-1.5 font-medium">{l.result}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </section>
  );
}
