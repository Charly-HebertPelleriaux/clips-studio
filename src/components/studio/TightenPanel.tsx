"use client";

/**
 * Silences et hésitations : retirés automatiquement des clips (lib/tighten.ts). Un interrupteur
 * les désactive (le clip garde toutes ses pauses) ou les réactive, si le résultat ne convient pas.
 */
import { fieldLabel } from "@/components/ui/button";
import Switch from "@/components/ui/Switch";
import type { Clip } from "@/lib/edit-plan";
import { findCuts } from "@/lib/tighten";
import { useTranscript } from "@/state/transcript";

const seconds = (s: number) => `${s.toFixed(1).replace(".", ",")} s`;

export default function TightenPanel({ clip, onChange }: { clip: Clip; onChange: (patch: Partial<Clip>) => void }) {
  const { state } = useTranscript();
  const tighten = clip.tighten;
  const enabled = Boolean(tighten?.enabled);
  const words = state.status === "done" ? state.transcript.words : null;
  // Clip créé sans transcription : les coupes se calculent quand on active l'option.
  const available = Boolean(tighten) || Boolean(words?.length);

  const toggle = (on: boolean) => {
    if (!on) return tighten && onChange({ tighten: { ...tighten, enabled: false } });
    const cuts = tighten?.cuts ?? (words ? findCuts(words, clip.start, clip.end, state.status === "done" ? state.transcript.loudness : undefined) : null);
    if (cuts) onChange({ tighten: { enabled: true, cuts } });
  };

  const cuts = tighten?.cuts ?? [];
  const removed = cuts.reduce((s, c) => s + (c.end - c.start), 0);
  const fillers = cuts.filter((c) => c.kind === "filler").length;
  const summary = !available
    ? "Transcription nécessaire : générez les sous-titres."
    : !enabled
      ? "Désactivé : le clip garde toutes ses pauses."
      : cuts.length === 0
        ? "Rien à retirer dans ce clip."
        : `${seconds(removed)} retirées · ${cuts.length} coupe${cuts.length > 1 ? "s" : ""}${
            fillers ? ` dont ${fillers} hésitation${fillers > 1 ? "s" : ""}` : ""
          }`;

  return (
    <div className="flex items-center justify-between gap-3">
      <div className="min-w-0">
        <p className={fieldLabel}>Silences et hésitations</p>
        <p className="mt-0.5 text-xs leading-snug text-subtle" aria-live="polite">
          {summary}
        </p>
      </div>
      <Switch checked={enabled} onChange={toggle} disabled={!available} label="Retirer les silences et les hésitations" />
    </div>
  );
}
