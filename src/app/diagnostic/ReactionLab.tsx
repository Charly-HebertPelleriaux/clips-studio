"use client";

/**
 * Banc d'essai des réactions visibles (sourire, rire, surprise, bouche ouverte, choc, réaction
 * émotionnelle, mouvement soudain), dans ce navigateur (MediaPipe Face Landmarker).
 *
 * Sur une vidéo choisie :
 * - si elle a déjà été transcrite ici : mêmes passages et mêmes images que l'analyse réelle,
 *   puis effet sur le préclassement (candidats avant / après, indices envoyés à l'IA) ;
 * - sinon : 8 passages de 30 s répartis dans la vidéo (parole inconnue : une bouche ouverte en
 *   parlant peut alors être comptée).
 * Mesures : chargement, durée totale, images lues, visages lus, arrêt éventuel ; expression
 * habituelle ; réactions repérées, avec leur instant. Rien n'est envoyé ni enregistré.
 */
import { useState } from "react";
import { button } from "@/components/ui/button";
import type { ReactionTrack } from "@/lib/ai/reactions";

type Line = { test: string; result: string };

/** Vidéos de mesure du projet (public/samples, en développement seulement). */
const SAMPLES = [
  ["test-visage.mp4", "Visage"],
  ["test-live-webcam.mp4", "Live avec webcam"],
  ["test-live-webcam-haut-droite.mp4", "Webcam en haut à droite"],
  ["test-parole.mp4", "Parole (podcast court)"],
  ["test-live-sans-webcam.mp4", "Live sans webcam"],
] as const;

const fmt = (s: number) => `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, "0")}`;
const sec = (ms: number) => `${(ms / 1000).toFixed(1).replace(".", ",")} s`;
const KINDS: Record<string, string> = {
  laugh: "rire",
  shock: "choc",
  surprise: "surprise",
  smile: "sourire",
  mouthOpen: "bouche ouverte",
  emotion: "réaction émotionnelle",
  motion: "mouvement soudain",
};

async function run(file: File, onLine: (l: Line) => void): Promise<ReactionTrack | null> {
  const [{ probeVideo }, detection, reactions, { reactionPlan }, { loadTranscript, transcriptKey }, editorial, { CLIP_SECONDS }, { fitLength }] =
    await Promise.all([
      import("@/lib/video/probe"),
      import("@/lib/video/reaction-detection"),
      import("@/lib/ai/reactions"),
      import("@/lib/ai/moments"),
      import("@/lib/storage/transcripts"),
      import("@/lib/ai/editorial"),
      import("@/lib/edit-plan"),
      import("@/lib/ai/sound-moments"),
    ]);
  detection.resetReactionFiles();
  const info = await probeVideo(file);
  onLine({ test: "Vidéo", result: `${file.name} · ${fmt(info.duration)} · ${info.width}×${info.height}` });
  if (!(await detection.reactionFilesPresent())) {
    onLine({ test: "Fichiers", result: "ABSENTS : lancez scripts/installer-reactions.sh (analyse sans réactions visibles)" });
    return null;
  }
  onLine({ test: "Fichiers", result: "présents" });

  const transcript = await loadTranscript(transcriptKey(file, info.duration)).catch(() => null);
  const words = transcript?.words ?? [];
  const length = fitLength(CLIP_SECONDS, info.duration);
  const plan = words.length
    ? reactionPlan(words, length, info.duration, transcript?.loudness, transcript?.sounds)
    : reactions.planReactionSamples(
        Array.from({ length: 8 }, (_, i) => {
          const start = Math.max(0, ((info.duration - 30) * i) / 7);
          return { start, end: Math.min(info.duration, start + 30) };
        }),
        [],
      );
  onLine({
    test: "Passages examinés",
    result: `${plan.windows.length} · ${plan.total} images prévues${words.length ? " (candidats de l'analyse réelle)" : " (vidéo pas encore transcrite : 8 passages de 30 s, parole inconnue)"}`,
  });

  const t0 = performance.now();
  const track = await detection.detectReactions(file, plan);
  const s = track.stats!;
  onLine({ test: "Chargement des modèles", result: sec(s.loadMs) });
  onLine({ test: "Durée totale", result: `${sec(performance.now() - t0)} · ${Math.round((s.totalMs - s.loadMs) / Math.max(1, s.frames))} ms par image` });
  onLine({ test: "Images lues", result: `${s.frames} · avec visage lisible ${s.faceFrames} · visages confiés au modèle ${s.landmarks}${s.stopped ? ` · ARRÊT (${s.stopped === "time" ? "temps maximal" : "aucun visage"})` : ""}` });
  onLine({ test: "Piste gardée", result: `${(JSON.stringify(track).length / 1024).toFixed(0)} Ko · ${track.windows.length} passages entièrement examinés` });

  const a = reactions.analyzeReactions(track, words);
  onLine({ test: "Expression habituelle", result: reactions.EXPRESSIONS.map((k, i) => `${k} ${a.base[i]}`).join(" · ") + ` (${a.readings} visages lus)` });
  onLine({
    test: "Part des visages par réaction",
    result: Object.entries(a.share)
      .filter(([, v]) => (v ?? 0) > 0)
      .map(([k, v]) => `${KINDS[k]} ${Math.round((v ?? 0) * 100)} %${(a.salience[k as keyof typeof a.salience] ?? 1) === 0 ? " (habituelle)" : ""}`)
      .join(" · ") || "aucune",
  });
  onLine({ test: "Réactions repérées", result: String(a.events.length) });
  for (const e of a.events.slice(0, 50)) {
    onLine({
      test: `  ${fmt(e.peak)}`,
      result: `${KINDS[e.kind]} · force ${Math.round(e.strength * 100)} % · ${e.frames} image${e.frames > 1 ? "s" : ""}${e.silent ? " · sans paroles" : ""}${e.face ? ` · visage ${Math.round(e.face * 100)} % de la hauteur` : ""}`,
    });
  }

  if (words.length) {
    const loud = transcript?.loudness;
    const before = editorial.preselect(words, length, 8, loud, transcript?.sounds);
    const after = editorial.preselect(words, length, 8, loud, transcript?.sounds, track);
    onLine({ test: "Candidats, avant", result: before.map((c) => `${fmt(c.start)} (${c.interest})`).join(" · ") });
    onLine({ test: "Candidats, avec réactions", result: after.map((c) => `${fmt(c.start)} (${c.interest})`).join(" · ") });
    for (const c of after.filter((c) => c.measures.reactions?.cues.length).slice(0, 8)) {
      const lines = reactions.describeReactions(c.measures.reactions ?? null);
      onLine({ test: `  ${fmt(c.start)}–${fmt(c.end)}`, result: `+${c.measures.reactions!.interest} · ${lines.join(" · ") || "réactions trop faibles pour être citées"}` });
    }
  }
  return track;
}

export default function ReactionLab() {
  const [lines, setLines] = useState<Line[]>([]);
  const [state, setState] = useState<"idle" | "busy" | "done">("idle");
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
      .then((file) => run(file, onLine))
      .then((track) => {
        (window as unknown as { __reactionLab?: unknown }).__reactionLab = { lines: acc, track };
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
    <section className="mt-10" data-testid="reaction-lab">
      <h2 className="font-display text-heading-sm font-semibold tracking-tight">Réactions visibles : banc d&apos;essai</h2>
      <p className="mt-1 text-body text-muted">
        Sourires, rires, surprises, bouches ouvertes, mouvements soudains repérés dans ce navigateur (MediaPipe). Ce sont des
        indices visuels, pas des émotions certaines ; personne n&apos;est identifié. Rien n&apos;est envoyé.
      </p>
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
      {state === "busy" && <p className="mt-3 text-body text-muted">Analyse en cours… (30 s au plus)</p>}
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
          <table className="mt-4 w-full text-left text-ui" data-testid="reaction-lab-results">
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
