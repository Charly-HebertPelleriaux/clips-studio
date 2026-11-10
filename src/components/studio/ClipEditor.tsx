"use client";

import { useEffect, useState } from "react";
import { button, fieldLabel } from "@/components/ui/button";
import { IconAlert, IconClose, IconPlayFill, IconPlus, IconTrash } from "@/components/ui/icons";
import { SHORTCUTS, withShortcut } from "@/lib/shortcuts";
import { useIsMac } from "@/state/useShortcuts";
import Segmented from "@/components/ui/Segmented";
import AutoFraming from "./AutoFraming";
import MontagePanel from "./MontagePanel";
import SubtitlesPanel from "./SubtitlesPanel";
import {
  addKeyframe,
  clamp,
  framingAt,
  HOOK_MAX_LENGTH,
  removeKeyframe,
  setFramingAt,
  type Clip,
  type Hook,
} from "@/lib/edit-plan";
import { computeCrop } from "@/lib/video/crop";
import type { VideoInfo } from "@/lib/video/probe";
import { formatTime, parseTime } from "@/lib/time";

interface Props {
  clip: Clip;
  clipNumber: number | null; // null = nouvel extrait pas encore ajouté
  info: VideoInfo;
  time: number;
  errors: string[];
  /** Dernière modification refusée (chevauchement) : message sous les horaires. */
  notice?: { id: number; text: string } | null;
  onChange: (patch: Partial<Clip>) => void;
  onPlay: () => void;
  onAdd: () => void;
  onRemove: () => void;
  onNew: () => void;
  onSeek: (time: number) => void;
}

const DEFAULT_HOOK: Hook = { text: "", duration: null };
/** Au-delà, on prévient : export plus long, et YouTube limite les Shorts à 3 minutes. */
const LONG_CLIP_SECONDS = 180;

/** Réglages de l'extrait actif : début, fin, montage automatique ou cadrage, accroche, sous-titres. */
export default function ClipEditor({
  clip,
  clipNumber,
  info,
  time,
  errors,
  notice,
  onChange,
  onPlay,
  onAdd,
  onRemove,
  onNew,
  onSeek,
}: Props) {
  const mac = useIsMac();
  const crop = computeCrop(info.width, info.height, clip.aspect, clip.framing.x, clip.framing.y);
  const canMoveX = crop.width < info.width - 1;
  const canMoveY = crop.height < info.height - 1;

  // Le cadrage se règle à l'instant de la tête de lecture (ramené dans l'extrait).
  const inClip = time >= clip.start - 0.01 && time <= clip.end + 0.01;
  const at = clamp(time, clip.start, clip.end);
  const pos = framingAt(clip.framing, at);
  const keyframes = clip.framing.keyframes ?? [];
  const animated = keyframes.length > 0;
  const setPos = (patch: Partial<{ x: number; y: number }>) =>
    onChange({ framing: setFramingAt(clip.framing, at, { ...pos, ...patch }) });

  const hook = clip.hook ?? DEFAULT_HOOK;
  const setHook = (patch: Partial<Hook>) => onChange({ hook: { ...hook, ...patch } });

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
            key={`start-${notice?.id ?? 0}`}
            label="Début"
            shortcut="I"
            value={clip.start}
            onCommit={(start) => onChange({ start })}
            onUseCursor={() => onChange({ start: time })}
          />
          <TimeField
            key={`end-${notice?.id ?? 0}`}
            label="Fin"
            shortcut="O"
            value={clip.end}
            onCommit={(end) => onChange({ end })}
            onUseCursor={() => onChange({ end: time })}
          />
        </div>
        {notice && (
          <p role="alert" className="-mt-2 flex items-start gap-2 text-[13px] leading-snug text-warning animate-fade-in">
            <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            {notice.text}
          </p>
        )}

        {/* Montage intelligent : seulement sur un extrait de la liste (pas sur le brouillon). */}
        <MontagePanel clip={clip} info={info} time={time} onChange={onChange} onSeek={onSeek} disabled={clipNumber === null} />

        {/* Recadrage simple (réglé à la main) : seulement sans montage automatique. */}
        {!clip.composition && (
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
                  value={pos.x}
                  onChange={(e) => setPos({ x: Number(e.target.value) })}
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
                  value={pos.y}
                  onChange={(e) => setPos({ y: Number(e.target.value) })}
                  className="flex-1"
                  aria-label="Position verticale du cadrage"
                />
                <span className="w-12 text-right">Bas</span>
              </label>
            )}
          </div>
          {!canMoveX && !canMoveY && (
            <p className="text-[13px] text-subtle">Déjà au bon format.</p>
          )}
          {(canMoveX || canMoveY) && (
            <>
              {animated && (
                <ul aria-label="Points de cadrage" className="mt-3 flex flex-wrap gap-1.5">
                  {keyframes.map((k) => {
                    const here = Math.abs(k.t - at) <= 0.2;
                    return (
                      <li
                        key={k.t}
                        className={`flex h-7 items-center rounded-full border pl-2.5 text-xs tabular-nums transition-colors ${
                          here ? "border-accent/70 bg-accent/10 text-fg" : "border-line text-muted"
                        }`}
                      >
                        <button type="button" onClick={() => onSeek(k.t)} title="Aller à ce point" className="hover:text-fg">
                          {formatTime(k.t)}
                        </button>
                        <button
                          type="button"
                          aria-label={`Retirer le point à ${formatTime(k.t)}`}
                          onClick={() => onChange({ framing: removeKeyframe(clip.framing, k.t) })}
                          className="ml-0.5 grid h-6 w-6 place-items-center rounded-full text-subtle hover:text-fg"
                        >
                          <IconClose className="h-3 w-3" />
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}

              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  disabled={!inClip}
                  title={inClip ? undefined : "Placez la tête de lecture dans l'extrait"}
                  onClick={() => onChange({ framing: addKeyframe(clip.framing, clip.start, at) })}
                  className={button("secondary", "sm")}
                >
                  <IconPlus className="h-3.5 w-3.5" />
                  {animated ? "Point ici" : "Animer le cadrage"}
                </button>
                {animated && (
                  <button
                    type="button"
                    onClick={() => onChange({ framing: { mode: clip.framing.mode, ...pos } })}
                    className={button("ghost", "sm")}
                  >
                    Cadrage fixe
                  </button>
                )}
              </div>
              <AutoFraming clip={clip} onChange={onChange} />
            </>
          )}
        </div>
        )}

        <div>
          <label htmlFor="hook-text" className={`mb-2 flex items-baseline justify-between ${fieldLabel}`}>
            Accroche
            <span className="text-xs font-normal tabular-nums text-subtle">
              {hook.text.length}/{HOOK_MAX_LENGTH}
            </span>
          </label>
          <textarea
            id="hook-text"
            rows={2}
            maxLength={HOOK_MAX_LENGTH}
            value={hook.text}
            onChange={(e) => setHook({ text: e.target.value })}
            placeholder="Ex. : Personne ne vous dit ça avant de vous lancer"
            className="block w-full resize-none rounded-xl border border-line bg-raised/60 px-3 py-2.5 text-[15px] leading-snug text-fg outline-none transition-colors placeholder:text-subtle focus:border-accent focus:bg-raised"
          />
          {hook.ideas && hook.ideas.length > 1 && (
            <div className="mt-2.5">
              <p id="hook-ideas" className="mb-1.5 text-xs text-subtle">
                Accroches proposées par l&apos;IA
              </p>
              <div role="group" aria-labelledby="hook-ideas" className="flex flex-wrap gap-1.5">
                {hook.ideas.map((idea) => {
                  const active = idea === hook.text;
                  return (
                    <button
                      key={idea}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setHook({ text: idea })}
                      className={`max-w-full rounded-lg border px-2.5 py-1.5 text-left text-[13px] leading-snug transition-colors ${
                        active ? "border-accent bg-accent/10 text-fg" : "border-line text-muted hover:border-line-strong hover:text-fg"
                      }`}
                    >
                      {idea}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
          {hook.text.trim() && (
            <div className="mt-2.5 space-y-2">
              <Segmented<"full" | "start">
                label="Durée d'affichage de l'accroche"
                options={[
                  { value: "full", label: "Tout le clip" },
                  { value: "start", label: "3 s" },
                ]}
                value={hook.duration === null ? "full" : "start"}
                onChange={(v) => setHook({ duration: v === "full" ? null : 3 })}
              />
              <p className="text-xs leading-snug text-subtle">
                {hook.place ? (
                  <>
                    Déplacée à la souris.{" "}
                    <button
                      type="button"
                      onClick={() => setHook({ place: undefined })}
                      className="rounded font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
                    >
                      Replacer automatiquement
                    </button>
                  </>
                ) : (
                  "Placée automatiquement : sur la jonction webcam / écran en écran partagé, en haut sinon. Glissez-la dans l'aperçu pour la déplacer."
                )}
              </p>
            </div>
          )}
        </div>

        <SubtitlesPanel clip={clip} onChange={onChange} />

        {clip.end - clip.start > LONG_CLIP_SECONDS && (
          <p className="flex items-start gap-2 text-[13px] leading-snug text-warning">
            <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            Plus de 3 min : trop long pour YouTube Shorts.
          </p>
        )}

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
          <button
            type="button"
            onClick={onAdd}
            disabled={errors.length > 0}
            title={withShortcut("Ajouter à la liste", "addClip", mac)}
            aria-keyshortcuts={SHORTCUTS.addClip.aria(mac)}
            className={button("primary", "md", "flex-1")}
          >
            <IconPlus className="h-4 w-4" />
            Ajouter à la liste
          </button>
        ) : (
          <>
            <button type="button" onClick={onNew} className={button("secondary", "md", "flex-1")}>
              <IconPlus className="h-4 w-4" />
              Nouvel extrait
            </button>
            <button
              type="button"
              onClick={onRemove}
              title={withShortcut("Supprimer l'extrait", "removeClip", mac)}
              aria-keyshortcuts="Delete Backspace"
              className={button("danger")}
            >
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
        title={`${label === "Fin" ? "Placer la fin" : "Placer le début"} à la tête de lecture (${shortcut})`}
        aria-keyshortcuts={shortcut}
        className="mt-1.5 flex h-7 w-full items-center justify-center gap-1.5 rounded-lg text-xs text-muted transition-colors hover:bg-raised hover:text-fg"
      >
        Placer au curseur
        <kbd className="rounded border border-line-strong px-1 text-[10px] font-semibold">{shortcut}</kbd>
      </button>
    </div>
  );
}
