"use client";

import { useEffect, useState } from "react";
import { button, fieldLabel } from "@/components/ui/button";
import { IconAlert, IconPlayFill, IconPlus, IconTrash } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { ASPECT_RATIOS, type AspectRatio, type Clip } from "@/lib/edit-plan";
import { computeCrop } from "@/lib/video/crop";
import type { VideoInfo } from "@/lib/video/probe";
import { formatTime, parseTime } from "@/lib/time";

interface Props {
  clip: Clip;
  clipNumber: number | null; // null = nouvel extrait pas encore ajouté
  info: VideoInfo;
  time: number;
  errors: string[];
  onChange: (patch: Partial<Clip>) => void;
  onPlay: () => void;
  onAdd: () => void;
  onRemove: () => void;
  onNew: () => void;
}

/** Réglages de l'extrait actif : début, fin, format, cadrage. */
export default function ClipEditor({
  clip,
  clipNumber,
  info,
  time,
  errors,
  onChange,
  onPlay,
  onAdd,
  onRemove,
  onNew,
}: Props) {
  const crop = computeCrop(info.width, info.height, clip.aspect, clip.framing.x, clip.framing.y);
  const canMoveX = crop.width < info.width - 1;
  const canMoveY = crop.height < info.height - 1;

  return (
    <section className="rounded-2xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="font-display text-base font-bold tracking-tight">
          {clipNumber === null ? "Nouvel extrait" : `Extrait ${clipNumber}`}
        </h2>
        <span className="rounded-full bg-raised px-2 py-0.5 text-xs font-semibold tabular-nums text-muted">
          {formatTime(clip.end - clip.start)}
        </span>
      </div>

      <div className="space-y-5 p-4">
        <div className="grid grid-cols-2 gap-3">
          <TimeField
            label="Début"
            shortcut="I"
            value={clip.start}
            onCommit={(start) => onChange({ start })}
            onUseCursor={() => onChange({ start: time })}
          />
          <TimeField
            label="Fin"
            shortcut="O"
            value={clip.end}
            onCommit={(end) => onChange({ end })}
            onUseCursor={() => onChange({ end: time })}
          />
        </div>

        <div>
          <p className={`mb-2 ${fieldLabel}`}>Format</p>
          <Segmented<AspectRatio>
            label="Format du clip"
            options={(Object.keys(ASPECT_RATIOS) as AspectRatio[]).map((a) => ({
              value: a,
              label: a,
              hint: ASPECT_RATIOS[a].hint,
            }))}
            value={clip.aspect}
            onChange={(aspect) => onChange({ aspect })}
          />
        </div>

        <div>
          <p className={`mb-2 ${fieldLabel}`}>Cadrage</p>
          <div className="space-y-1">
            {canMoveX && (
              <label className="flex items-center gap-3 text-[13px] text-subtle">
                <span className="w-12">Gauche</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={clip.framing.x}
                  onChange={(e) => onChange({ framing: { ...clip.framing, x: Number(e.target.value) } })}
                  className="flex-1"
                  aria-label="Position horizontale du cadrage"
                />
                <span className="w-12 text-right">Droite</span>
              </label>
            )}
            {canMoveY && (
              <label className="flex items-center gap-3 text-[13px] text-subtle">
                <span className="w-12">Haut</span>
                <input
                  type="range"
                  min={0}
                  max={1}
                  step={0.01}
                  value={clip.framing.y}
                  onChange={(e) => onChange({ framing: { ...clip.framing, y: Number(e.target.value) } })}
                  className="flex-1"
                  aria-label="Position verticale du cadrage"
                />
                <span className="w-12 text-right">Bas</span>
              </label>
            )}
          </div>
          {!canMoveX && !canMoveY && (
            <p className="text-[13px] text-subtle">La vidéo a déjà ce format : rien à recadrer.</p>
          )}
          {(canMoveX || canMoveY) && (
            <p className="mt-1 text-xs text-subtle">Vous pouvez aussi faire glisser la zone claire sur la vidéo.</p>
          )}
        </div>

        {errors.length > 0 && (
          <ul role="alert" className="space-y-1 rounded-xl border border-danger/30 bg-danger/10 px-3 py-2 text-[13px] text-danger">
            {errors.map((e) => (
              <li key={e} className="flex items-start gap-2">
                <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {e}
              </li>
            ))}
          </ul>
        )}
      </div>

      <div className="flex flex-wrap gap-2 border-t border-line p-4">
        <button type="button" onClick={onPlay} className={button("secondary")}>
          <IconPlayFill className="h-3 w-3" />
          Lire l&apos;extrait
        </button>
        {clipNumber === null ? (
          <button type="button" onClick={onAdd} disabled={errors.length > 0} className={button("primary", "md", "flex-1")}>
            <IconPlus className="h-4 w-4" />
            Ajouter à la liste
          </button>
        ) : (
          <>
            <button type="button" onClick={onNew} className={button("secondary", "md", "flex-1")}>
              <IconPlus className="h-4 w-4" />
              Nouvel extrait
            </button>
            <button type="button" onClick={onRemove} className={button("danger")}>
              <IconTrash className="h-4 w-4" />
              Supprimer
            </button>
          </>
        )}
      </div>
    </section>
  );
}

function TimeField({
  label,
  shortcut,
  value,
  onCommit,
  onUseCursor,
}: {
  label: string;
  shortcut: string;
  value: number;
  onCommit: (v: number) => void;
  onUseCursor: () => void;
}) {
  const [text, setText] = useState(formatTime(value));
  const [invalid, setInvalid] = useState(false);
  useEffect(() => {
    setText(formatTime(value));
    setInvalid(false);
  }, [value]);

  const commit = () => {
    const parsed = parseTime(text);
    if (parsed === null) setInvalid(true);
    else onCommit(parsed);
  };

  return (
    <div>
      <label className={fieldLabel}>
        {label}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          inputMode="decimal"
          aria-invalid={invalid}
          className={`mt-1.5 block h-10 w-full rounded-xl border bg-raised/60 px-3 font-sans text-[15px] font-semibold tabular-nums text-fg outline-none transition-colors focus:border-accent focus:bg-raised ${
            invalid ? "border-danger" : "border-line"
          }`}
        />
      </label>
      <button
        type="button"
        onClick={onUseCursor}
        className="mt-1.5 flex h-7 w-full items-center justify-center gap-1.5 rounded-lg text-xs text-muted transition-colors hover:bg-raised hover:text-fg"
      >
        Placer au curseur
        <kbd className="rounded border border-line-strong px-1 text-[10px] font-semibold">{shortcut}</kbd>
      </button>
    </div>
  );
}
