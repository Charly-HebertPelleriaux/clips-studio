"use client";

import Segmented from "@/components/ui/Segmented";
import { fieldLabel } from "@/components/ui/button";
import { IconAlert } from "@/components/ui/icons";
import BrollPanel from "./BrollPanel";
import LevelPanel from "./LevelPanel";
import MontagePanel from "./MontagePanel";
import SubtitlesPanel from "./SubtitlesPanel";
import TightenPanel from "./TightenPanel";
import { HOOK_MAX_LENGTH, type Clip, type Hook } from "@/lib/edit-plan";
import type { VideoInfo } from "@/lib/video/probe";
import { formatTime } from "@/lib/time";
import { outputDuration } from "@/lib/tighten";
import { t } from "@/i18n";

interface Props {
  clip: Clip;
  /** Titre du moment fort dont vient le clip (null s'il n'est pas connu). */
  title: string | null;
  info: VideoInfo;
  time: number;
  errors: string[];
  onChange: (patch: Partial<Clip>) => void;
  onSeek: (time: number) => void;
  /** Place la lecture à cet instant (vidéo source) et la lance : écouter un passage. */
  onListen?: (time: number) => void;
}

const DEFAULT_HOOK: Hook = { text: "", duration: null };

/**
 * Réglages du clip ouvert : montage intelligent, B-Roll (Pro, Ultra), silences et hésitations,
 * volume harmonisé, accroche, sous-titres.
 * Début, fin et durée ne se règlent plus (refonte du 12 novembre 2026) : le clip garde les
 * bornes choisies par l'analyse (15 à 45 s). Le recadrage à la main est masqué (FramingPanel).
 */
export default function ClipEditor({ clip, title, info, time, errors, onChange, onSeek, onListen }: Props) {
  const hook = clip.hook ?? DEFAULT_HOOK;
  const setHook = (patch: Partial<Hook>) => onChange({ hook: { ...hook, ...patch } });

  return (
    <section className="rounded-2xl border border-line bg-surface">
      <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-3">
        <h2 className="min-w-0 truncate font-display text-base font-bold tracking-tight" title={title ?? undefined}>
          {title || t.studio.yourClip}
        </h2>
        <span className="shrink-0 rounded-full bg-raised px-2 py-0.5 text-xs font-semibold tabular-nums text-muted">
          {formatTime(outputDuration(clip), false)}
        </span>
      </div>

      <div className="space-y-5 p-4">
        <MontagePanel clip={clip} info={info} time={time} onChange={onChange} onSeek={onSeek} />

        <BrollPanel clip={clip} onChange={onChange} onSeek={onSeek} />

        <TightenPanel clip={clip} onChange={onChange} onListen={onListen ?? onSeek} />

        <LevelPanel clip={clip} onChange={onChange} />

        <div>
          <label htmlFor="hook-text" className={`mb-2 flex items-baseline justify-between ${fieldLabel}`}>
            {t.studio.hook}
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
            placeholder={t.studio.hookPlaceholder}
            className="block w-full resize-none rounded-xl border border-line bg-raised/60 px-3 py-2.5 text-[15px] leading-snug text-fg outline-none transition-colors placeholder:text-subtle focus:border-accent focus:bg-raised"
          />
          {hook.ideas && hook.ideas.length > 1 && (
            <div className="mt-2.5">
              <p id="hook-ideas" className="mb-1.5 text-xs text-subtle">
                {t.studio.hookIdeas}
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
              <Segmented<"full" | "3" | "5">
                label={t.studio.hookDuration}
                options={[
                  { value: "full", label: t.studio.wholeClip },
                  { value: "3", label: "3 s" },
                  { value: "5", label: "5 s" },
                ]}
                value={hook.duration === null ? "full" : hook.duration >= 5 ? "5" : "3"}
                onChange={(v) => setHook({ duration: v === "full" ? null : Number(v) })}
              />
              {hook.place && (
                <button
                  type="button"
                  onClick={() => setHook({ place: undefined })}
                  className="rounded text-xs font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
                >
                  {t.studio.replaceAuto}
                </button>
              )}
            </div>
          )}
        </div>

        <SubtitlesPanel clip={clip} time={time} onChange={onChange} onSeek={onSeek} />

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
    </section>
  );
}
