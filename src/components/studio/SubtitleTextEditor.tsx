"use client";

/**
 * « Modifier le texte » des sous-titres : un bouton qui déroule la liste des sous-titres du clip,
 * chacun modifiable. Sert à corriger une erreur de transcription ; l'aperçu se met à jour en
 * direct et le karaoké garde son rythme (lib/subtitle-edit.ts). Les corrections ne valent que
 * pour ce clip. « Rétablir l'original » reprend la transcription.
 */
import { useEffect, useId, useState } from "react";
import { button } from "@/components/ui/button";
import { IconChevronDown, IconPencil } from "@/components/ui/icons";
import type { SubtitleCue } from "@/lib/edit-plan";
import { editCueText, editedCount } from "@/lib/subtitle-edit";
import { formatTime } from "@/lib/time";
import { usePresence } from "@/state/usePresence";

const sameBounds = (a: SubtitleCue, b: SubtitleCue) => Math.abs(a.start - b.start) < 0.01 && Math.abs(a.end - b.end) < 0.01;

export default function SubtitleTextEditor({
  cues,
  original,
  clipStart,
  time,
  onChange,
  onSeek,
}: {
  /** Sous-titres du clip (éventuellement déjà corrigés). */
  cues: SubtitleCue[];
  /** Sous-titres tels que transcrits, pour ce passage. */
  original: SubtitleCue[];
  clipStart: number;
  /** Tête de lecture : le sous-titre en cours est mis en évidence. */
  time: number;
  onChange: (cues: SubtitleCue[]) => void;
  onSeek: (time: number) => void;
}) {
  const [open, setOpen] = useState(false);
  const panel = usePresence(open);
  const id = useId();
  const edited = editedCount(cues, original);

  const setText = (index: number, text: string) => {
    const cue = cues[index];
    // Base : le sous-titre d'origine (minutage de la transcription), sinon l'actuel.
    const base = original.find((o) => sameBounds(o, cue)) ?? cue;
    const next = editCueText(base, text);
    onChange(cues.map((c, i) => (i === index ? next : c)));
  };

  return (
    <div className="mt-2.5">
      <button
        type="button"
        aria-expanded={open}
        aria-controls={id}
        onClick={() => setOpen((o) => !o)}
        className={button("secondary", "md", "w-full")}
      >
        <IconPencil className="h-4 w-4" />
        Modifier le texte
        <IconChevronDown className={`h-4 w-4 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      {panel.mounted && (
        <div
          id={id}
          className={`mt-2 overflow-hidden rounded-xl border border-line bg-raised/40 ${
            panel.leaving ? "pointer-events-none animate-fade-out" : "animate-fade-in"
          }`}
        >
          <div className="flex items-center justify-between gap-2 border-b border-line px-3 py-2 text-xs text-subtle">
            <span className="min-w-0 truncate tabular-nums">
              {cues.length} sous-titre{cues.length > 1 ? "s" : ""}
              {edited > 0 && ` · ${edited} corrigé${edited > 1 ? "s" : ""}`}
            </span>
            {edited > 0 && (
              <button
                type="button"
                onClick={() => onChange(original)}
                title="Reprendre le texte de la transcription"
                className="shrink-0 whitespace-nowrap rounded font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
              >
                Rétablir l&apos;original
              </button>
            )}
          </div>
          {cues.length === 0 ? (
            <p className="px-3 py-3 text-[13px] text-subtle">Aucune parole dans ce clip.</p>
          ) : (
            <ol className="max-h-72 divide-y divide-line overflow-y-auto overscroll-contain">
              {cues.map((cue, i) => (
                <CueRow
                  key={`${cue.start}-${cue.end}`}
                  cue={cue}
                  at={Math.max(0, cue.start - clipStart)}
                  current={time >= cue.start && time < cue.end}
                  changed={!original.some((o) => sameBounds(o, cue) && o.text.trim() === cue.text.trim())}
                  onText={(text) => setText(i, text)}
                  onSeek={() => onSeek(Math.max(cue.start, clipStart))}
                />
              ))}
            </ol>
          )}
        </div>
      )}
    </div>
  );
}

function CueRow({
  cue,
  at,
  current,
  changed,
  onText,
  onSeek,
}: {
  cue: SubtitleCue;
  at: number;
  current: boolean;
  changed: boolean;
  onText: (text: string) => void;
  onSeek: () => void;
}) {
  // Texte tapé, gardé tel quel pendant la saisie (espaces compris) ; le clip reçoit le texte nettoyé.
  const [draft, setDraft] = useState(cue.text);
  const [focused, setFocused] = useState(false);
  useEffect(() => {
    if (!focused) setDraft(cue.text);
  }, [cue.text, focused]);

  return (
    <li className={`flex items-start gap-2 px-2 py-1.5 transition-colors ${current ? "bg-accent/[0.08]" : ""}`}>
      <button
        type="button"
        onClick={onSeek}
        title="Aller à ce sous-titre"
        className={`mt-1 w-11 shrink-0 rounded-md py-1 text-center text-[11px] font-semibold tabular-nums transition-colors hover:bg-raised hover:text-fg ${
          current ? "text-accent" : "text-subtle"
        }`}
      >
        {formatTime(at, false)}
      </button>
      <textarea
        value={draft}
        rows={1}
        spellCheck
        aria-label={`Sous-titre à ${formatTime(at, false)}`}
        placeholder="(sous-titre masqué)"
        onFocus={() => setFocused(true)}
        onBlur={() => {
          setFocused(false);
          setDraft(cue.text);
        }}
        onChange={(e) => {
          setDraft(e.target.value);
          onText(e.target.value);
        }}
        onKeyDown={(e) => {
          // Entrée valide (pas de retour à la ligne dans un sous-titre) ; Échap sort du champ.
          if (e.key === "Enter" || e.key === "Escape") {
            e.preventDefault();
            e.currentTarget.blur();
          }
        }}
        className={`min-h-8 w-full resize-none rounded-lg border bg-transparent px-2 py-1.5 text-[13px] leading-snug text-fg outline-none transition-colors [field-sizing:content] placeholder:text-subtle focus:border-accent focus:bg-raised ${
          changed ? "border-accent/40" : "border-transparent hover:border-line"
        }`}
      />
    </li>
  );
}
