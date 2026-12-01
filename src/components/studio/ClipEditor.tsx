"use client";

import HookDurationField from "@/components/ui/HookDurationField";
import { IconAlert } from "@/components/ui/icons";
import { brollAllowed } from "@/lib/offer";
import { useAuth } from "@/state/auth";
import BrollPanel from "./BrollPanel";
import LevelPanel from "./LevelPanel";
import MontagePanel from "./MontagePanel";
import SubtitlesPanel from "./SubtitlesPanel";
import TightenPanel from "./TightenPanel";
import VoicePanel from "./VoicePanel";
import { HOOK_MAX_LENGTH, type Clip, type Hook } from "@/lib/edit-plan";
import type { VideoInfo } from "@/lib/video/probe";
import { formatTime } from "@/lib/time";
import { displayClip, outputDuration } from "@/lib/tighten";
import { hiddenAutoHook } from "@/lib/video/overlays";
import { useActiveOverlayFace } from "@/state/useBrandMark";
import { useState } from "react";
import { t } from "@/i18n";
import { useShortcuts } from "@/state/useShortcuts";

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
  /** B-Roll sélectionné dans la timeline : sa carte est mise en avant dans la liste des B-Roll. */
  selectedBroll?: string | null;
  onSelectBroll?: (id: string | null) => void;
  /** Onglet ouvert, tenu par le Studio (la timeline le change). */
  tab: ClipTab;
  onTab: (tab: ClipTab) => void;
}

export type ClipTab = "settings" | "broll" | "sound" | "captions" | "text";

const DEFAULT_HOOK: Hook = { text: "", duration: null };

/**
 * Réglages du clip ouvert, un onglet par piste de la timeline : Réglages (montage intelligent),
 * Son (silences, volume, voix), Légende (sous-titres), Texte (accroche), B-Roll (Pro, Ultra).
 * Le Studio tient l'onglet ouvert : cliquer une piste de la timeline ouvre le sien.
 */
export default function ClipEditor({ clip, title, info, time, errors, onChange, onSeek, onListen, selectedBroll, onSelectBroll, tab, onTab }: Props) {
  const hook = clip.hook ?? DEFAULT_HOOK;
  const setHook = (patch: Partial<Hook>) => onChange({ hook: { ...hook, ...patch } });
  // Accroche automatique masquée (aucune place fixe ne convient) : même calcul que l'aperçu et l'export (1080 × 1920).
  const family = useActiveOverlayFace();
  const [measure] = useState(() => (typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d")));
  const hidden = measure && family && clip.composition?.segments.length ? hiddenAutoHook(measure, 1080, 1920, displayClip(clip), family) : null;

  const { offer } = useAuth();
  // Même condition que BrollPanel : pas d'onglet si le clip n'a pas de B-Roll et que l'offre ne les comprend pas.
  const hasBroll = !!clip.broll || brollAllowed(offer);
  const current = hasBroll || tab !== "broll" ? tab : "settings";

  const tabs: { id: ClipTab; label: string }[] = [
    { id: "settings", label: t.studio.settingsTab },
    { id: "sound", label: t.studio.soundTab },
    { id: "captions", label: t.studio.captionsTab },
    { id: "text", label: t.studio.textTab },
    // En dernier : présent ou non selon l'offre, il ne décale pas les autres onglets ni leurs raccourcis.
    ...(hasBroll ? [{ id: "broll" as const, label: t.broll.title }] : []),
  ];

  // 1 à 5 : l'onglet du même rang (AZERTY : la touche physique, « & » donne Digit1).
  useShortcuts({
    openTab: (e) => {
      const tab = tabs[(Number(e.code.slice(-1)) || Number(e.key)) - 1];
      if (!tab) return false;
      onTab(tab.id);
    },
  });

  return (
    <section className="rounded-card border border-line bg-surface">
      <div className="border-b border-line px-4 pt-3">
        <div className="flex items-center justify-between gap-3">
          <h2 className="min-w-0 truncate font-display text-lead font-semibold tracking-tight" title={title ?? undefined}>
            {title || t.studio.yourClip}
          </h2>
          <span className="shrink-0 rounded-full bg-raised px-2 py-0.5 text-caption font-semibold tabular-nums text-muted">
            {formatTime(outputDuration(clip), false)}
          </span>
        </div>

        <div role="tablist" aria-label={title || t.studio.yourClip} className="-mx-4 -mb-px mt-2.5 flex gap-4 overflow-x-auto px-4 [scrollbar-width:none]">
            {tabs.map(({ id, label }, i) => {
              const selected = current === id;
              return (
                <button
                  key={id}
                  id={`clip-tab-${id}`}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  aria-controls="clip-tabpanel"
                  aria-keyshortcuts={String(i + 1)}
                  title={`${label} (${i + 1})`}
                  onClick={() => onTab(id)}
                  className={`flex h-9 shrink-0 items-center gap-2 border-b-2 text-body font-semibold transition-colors ${
                    selected ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"
                  }`}
                >
                  {label}
                </button>
              );
            })}
        </div>
      </div>

      {/* Une section par réglage, séparées d'un filet : plus lisible qu'un empilement. */}
      <div
        key={current}
        id="clip-tabpanel"
        role="tabpanel"
        aria-labelledby={`clip-tab-${current}`}
        className="animate-fade-in divide-y divide-line px-4 [&>*]:py-4"
      >
        {current === "broll" && (
          <BrollPanel clip={clip} onChange={onChange} onSeek={onSeek} selected={selectedBroll} onSelect={onSelectBroll} />
        )}
        {current === "settings" && <MontagePanel clip={clip} info={info} time={time} onChange={onChange} onSeek={onSeek} />}
        {current === "sound" && (
          <>
            <TightenPanel clip={clip} onChange={onChange} onListen={onListen ?? onSeek} />
            <LevelPanel clip={clip} onChange={onChange} />
            <VoicePanel clip={clip} disabled={false} />
          </>
        )}
        {current === "captions" && <SubtitlesPanel clip={clip} time={time} onChange={onChange} onSeek={onSeek} />}
        {current === "text" && (
            <div>
              <label htmlFor="hook-text" className="sr-only">
                {t.studio.hook}
              </label>
              <div className="relative">
              <textarea
                id="hook-text"
                rows={3}
                maxLength={HOOK_MAX_LENGTH}
                value={hook.text}
                onChange={(e) => setHook({ text: e.target.value })}
                placeholder={t.studio.hookPlaceholder}
                className="block w-full resize-none rounded-field border border-line bg-raised/60 px-3 pb-6 pt-2.5 text-lead leading-snug text-fg outline-none transition-colors placeholder:text-subtle focus:border-accent focus:bg-raised"
              />
                <span className="pointer-events-none absolute bottom-2 right-3 text-micro tabular-nums text-subtle">
                  {hook.text.length}/{HOOK_MAX_LENGTH}
                </span>
              </div>
              {hidden && (
                <div role="status" className="mt-2 rounded-field border border-line bg-raised/60 px-3 py-2 text-caption leading-relaxed text-muted">
                  <p>{t.studio.hookHidden}</p>
                  <button
                    type="button"
                    onClick={() => setHook({ place: hidden.place })}
                    className="mt-1.5 rounded font-semibold text-fg underline-offset-2 hover:underline"
                  >
                    {t.studio.showHookAnyway}
                  </button>
                </div>
              )}
              {hook.ideas && (hook.ideas.length > 1 || (hook.ideas.length === 1 && !hook.text.trim())) && (
                <div className="mt-2.5">
                  <p id="hook-ideas" className="mb-1.5 text-caption text-subtle">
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
                          className={`max-w-full rounded-control border px-2.5 py-1.5 text-left text-ui leading-snug transition-colors ${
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
                  <HookDurationField
                    label={t.studio.hookDuration}
                    value={hook.duration}
                    onChange={(duration) => setHook({ duration })}
                  />
                  {hook.place && (
                    <button
                      type="button"
                      onClick={() => setHook({ place: undefined })}
                      className="rounded text-caption font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
                    >
                      {t.studio.replaceAuto}
                    </button>
                  )}
                </div>
              )}
            </div>
        )}

        {errors.length > 0 && (
          <ul role="alert" className="space-y-1 rounded-field border border-danger/30 bg-danger/10 px-3 py-2 text-ui text-danger">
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
