"use client";

import { useEffect, useState } from "react";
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
    <section className="rounded-2xl bg-panel p-5">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-lg font-bold">
          {clipNumber === null ? "Nouvel extrait" : `Extrait ${clipNumber}`}
        </h2>
        <span className="text-sm tabular-nums text-dim">
          {formatTime(clip.end - clip.start)}
        </span>
      </div>

      <div className="mt-4 grid grid-cols-2 gap-3">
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

      <fieldset className="mt-5">
        <legend className="mb-2 text-xs font-semibold uppercase tracking-wider text-dim">Format</legend>
        <div className="grid grid-cols-3 gap-2">
          {(Object.keys(ASPECT_RATIOS) as AspectRatio[]).map((a) => (
            <button
              key={a}
              type="button"
              aria-pressed={clip.aspect === a}
              onClick={() => onChange({ aspect: a })}
              className={`rounded-xl border px-2 py-2.5 text-center transition ${
                clip.aspect === a
                  ? "border-accent bg-accent/15 text-white"
                  : "border-edge text-dim hover:border-dim hover:text-white"
              }`}
            >
              <span className="block font-display font-bold">{a}</span>
              <span className="block text-[10px] leading-tight">{ASPECT_RATIOS[a].hint}</span>
            </button>
          ))}
        </div>
      </fieldset>

      <div className="mt-5">
        <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-dim">Cadrage</p>
        {canMoveX && (
          <label className="flex items-center gap-3 text-sm">
            <span className="w-16 text-dim">Gauche</span>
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
            <span className="w-16 text-right text-dim">Droite</span>
          </label>
        )}
        {canMoveY && (
          <label className="flex items-center gap-3 text-sm">
            <span className="w-16 text-dim">Haut</span>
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
            <span className="w-16 text-right text-dim">Bas</span>
          </label>
        )}
        {!canMoveX && !canMoveY && (
          <p className="text-sm text-dim">La vidéo a déjà ce format : rien à recadrer.</p>
        )}
        {(canMoveX || canMoveY) && (
          <p className="mt-1 text-xs text-dim">Astuce : déplacez directement la zone claire sur la vidéo.</p>
        )}
      </div>

      {errors.length > 0 && (
        <ul role="alert" className="mt-4 space-y-1 rounded-xl bg-red-500/15 px-3 py-2 text-sm text-red-300">
          {errors.map((e) => (
            <li key={e}>{e}</li>
          ))}
        </ul>
      )}

      <div className="mt-5 flex flex-wrap gap-2">
        <button
          type="button"
          onClick={onPlay}
          className="rounded-full border border-edge px-4 py-2 text-sm font-semibold hover:border-dim"
        >
          ▶ Lire l&apos;extrait
        </button>
        {clipNumber === null ? (
          <button
            type="button"
            onClick={onAdd}
            disabled={errors.length > 0}
            className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-105 disabled:opacity-50"
          >
            + Ajouter à la liste
          </button>
        ) : (
          <>
            <button
              type="button"
              onClick={onNew}
              className="rounded-full border border-edge px-4 py-2 text-sm font-semibold hover:border-dim"
            >
              + Nouvel extrait
            </button>
            <button
              type="button"
              onClick={onRemove}
              className="rounded-full px-4 py-2 text-sm font-semibold text-red-300 hover:bg-red-500/15"
            >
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
      <label className="text-xs font-semibold uppercase tracking-wider text-dim">
        {label}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onBlur={commit}
          onKeyDown={(e) => e.key === "Enter" && commit()}
          inputMode="decimal"
          className={`mt-1 block w-full rounded-lg border bg-panel-2 px-3 py-2 font-sans text-base font-medium tabular-nums text-white outline-none focus:border-accent ${
            invalid ? "border-red-400" : "border-edge"
          }`}
        />
      </label>
      <button
        type="button"
        onClick={onUseCursor}
        className="mt-1.5 w-full rounded-lg bg-panel-2 px-2 py-1.5 text-xs text-dim hover:text-white"
      >
        Placer au curseur <kbd className="ml-1 rounded border border-edge px-1">{shortcut}</kbd>
      </button>
    </div>
  );
}
