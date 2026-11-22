"use client";

/**
 * « Améliorer la voix » (onglet Exportation, juste sous « Améliorer la qualité »). Un interrupteur,
 * désactivé par défaut : rien n'est lu ni calculé tant que l'utilisateur ne l'a pas activé.
 * Activé : le son du clip est analysé et débruité dans le navigateur (lib/audio/denoise.ts), puis
 * le panneau dit ce qui a été entendu (ventilation, souffle, vent…) et de combien le bruit baisse.
 * « Réglages » (replié) : intensité Légère / Normale, et écoute avant / après du clip (bascule sans
 * arrêter la lecture, voix au même volume). Le calcul est gardé en mémoire : l'export le réutilise.
 */
import { memo, useEffect, useRef, useState } from "react";
import Segmented from "@/components/ui/Segmented";
import Switch from "@/components/ui/Switch";
import { fieldLabel } from "@/components/ui/button";
import { IconAlert } from "@/components/ui/icons";
import { t } from "@/i18n";
import type { Clip } from "@/lib/edit-plan";
import { activeVoice, voiceStrength, voiceVerdict, VOICE_ENGINE, type ClipVoice, type VoiceStrength } from "@/lib/audio/voice";
import type { VoiceAudio, VoiceComparison } from "@/lib/audio/voice-audio";
import { formatTime } from "@/lib/time";
import { useProject } from "@/state/project";

function VoicePanel({ clip, disabled }: { clip: Clip; disabled: boolean }) {
  const { state, updateActive, setVoiceMeasure } = useProject();
  const file = state.source?.file ?? null;
  const voice = clip.voice;
  const enabled = Boolean(voice?.enabled);
  const strength = voiceStrength(clip);
  const measure = activeVoice(clip);
  const [open, setOpen] = useState(false);
  const [status, setStatus] = useState<"idle" | "busy" | "error" | "no-audio">("idle");

  // Diagnostic (et calcul gardé en mémoire pour l'écoute et l'export) : seulement si activé et pas
  // déjà à jour pour ces bornes et cette intensité.
  const key = enabled && file && !measure ? JSON.stringify([file.name, file.size, clip.id, clip.start, clip.end, strength]) : null;
  useEffect(() => {
    if (!key || !file) {
      setStatus("idle");
      return;
    }
    let live = true;
    setStatus("busy");
    const timer = setTimeout(() => {
      import("@/lib/audio/voice-audio")
        .then(({ processedClipAudio }) => processedClipAudio(file, clip.start, clip.end, strength))
        .then((audio) => {
          if (!live) return;
          if (!audio) return setStatus("no-audio");
          setVoiceMeasure(clip.id, { engine: VOICE_ENGINE, range: [clip.start, clip.end], strength, report: audio.report });
          setStatus("idle");
        })
        .catch((e) => {
          console.error(e);
          if (live) setStatus("error");
        });
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` résume tout ce qui compte.
  }, [key]);

  const set = (patch: Partial<ClipVoice>) => updateActive({ voice: { enabled: true, ...voice, ...patch } });
  const toggle = (on: boolean) => (on ? set({ enabled: true }) : updateActive({ voice: voice ? { ...voice, enabled: false } : undefined }));

  const report = measure?.report ?? null;
  const verdict = report ? voiceVerdict(report) : null;
  const kinds = report ? report.kinds.map((k) => t.voice.kinds[k]) : [];
  const decibels = (db: number) => String(Math.max(1, Math.round(db)));

  return (
    <div className="mb-3 rounded-xl border border-line bg-raised/40 px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <p className={fieldLabel}>{t.voice.title}</p>
        <Switch checked={enabled} onChange={toggle} disabled={disabled} label={t.voice.label} />
      </div>
      {enabled && (
        <div className="mt-1.5 space-y-1 text-xs leading-snug text-subtle" aria-live="polite">
          {!report && status === "busy" && <p>{t.voice.analysing}</p>}
          {!report && status === "error" && <p className="text-warning">{t.voice.analysisFailed}</p>}
          {!report && status === "no-audio" && <p>{t.voice.noAudio}</p>}
          {report && verdict === "no-speech" && <p>{t.voice.noSpeech}</p>}
          {report && verdict === "clean" && <p>{t.voice.clean}</p>}
          {report && verdict !== "clean" && verdict !== "no-speech" && (
            <>
              {kinds.length > 0 && <p className="text-[13px] text-fg">{t.voice.found(kinds.join(", "))}</p>}
              {report.reduction >= 1 && <p>{t.voice.result(decibels(report.reduction))}</p>}
              {verdict === "very-noisy" && (
                <p className="flex items-start gap-1.5 text-warning">
                  <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
                  {t.voice.veryNoisy}
                </p>
              )}
            </>
          )}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="rounded text-xs font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
          >
            {t.voice.settings} {open ? "▴" : "▾"}
          </button>
          {open && (
            <div className="space-y-2.5 pt-1">
              <Segmented<VoiceStrength>
                label={t.voice.strength}
                options={(["light", "normal"] as const).map((v) => ({ value: v, label: t.voice.strengths[v] }))}
                value={strength}
                onChange={(v) => set({ strength: v })}
              />
              <p>{t.voice.strengthHint}</p>
              {file && <Listen clip={clip} file={file} strength={strength} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Écoute avant / après du clip entier : les deux sons joués ensemble, on passe de l'un à l'autre. */
function Listen({ clip, file, strength }: { clip: Clip; file: File; strength: VoiceStrength }) {
  const [status, setStatus] = useState<"idle" | "busy" | "ready" | "error">("idle");
  const [after, setAfter] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const player = useRef<VoiceComparison | null>(null);

  // Autre clip, autres bornes ou autre intensité : le lecteur est refait.
  useEffect(() => {
    setStatus("idle");
    setPlaying(false);
    setPosition(0);
    return () => {
      player.current?.dispose();
      player.current = null;
    };
  }, [clip.id, clip.start, clip.end, strength]);

  // Position affichée pendant la lecture.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    const tick = () => {
      if (player.current) setPosition(player.current.position);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing]);

  const ensure = async (): Promise<VoiceComparison | null> => {
    if (player.current) return player.current;
    setStatus("busy");
    try {
      const { processedClipAudio, VoiceComparison: Comparison } = await import("@/lib/audio/voice-audio");
      const audio: VoiceAudio | null = await processedClipAudio(file, clip.start, clip.end, strength);
      if (!audio) throw new Error("no audio");
      const p = new Comparison(audio, clip.start, clip.end);
      p.setAfter(after);
      p.onEnded = () => {
        setPlaying(false);
        setPosition(p.duration);
      };
      player.current = p;
      setStatus("ready");
      return p;
    } catch (e) {
      console.error(e);
      setStatus("error");
      return null;
    }
  };

  const togglePlay = async () => {
    const p = await ensure();
    if (!p) return;
    if (p.playing) {
      p.pause();
      setPlaying(false);
    } else {
      try {
        await p.play();
        setPlaying(true);
      } catch (e) {
        console.error(e);
        setStatus("error");
      }
    }
  };

  const choose = (v: "before" | "after") => {
    setAfter(v === "after");
    player.current?.setAfter(v === "after");
  };

  const duration = Math.max(0, clip.end - clip.start);
  return (
    <div className="space-y-2">
      <p className={fieldLabel}>{t.voice.listen}</p>
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => void togglePlay()}
          disabled={status === "busy" || status === "error"}
          aria-label={playing ? t.voice.pause : t.voice.play}
          title={playing ? t.voice.pause : t.voice.play}
          className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-white transition-opacity disabled:opacity-50"
        >
          {playing ? (
            <svg viewBox="0 0 16 16" className="h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
              <rect x="3" y="2" width="3.5" height="12" rx="1" />
              <rect x="9.5" y="2" width="3.5" height="12" rx="1" />
            </svg>
          ) : (
            <svg viewBox="0 0 16 16" className="ml-0.5 h-3.5 w-3.5" fill="currentColor" aria-hidden="true">
              <path d="M4 2.5v11a.5.5 0 0 0 .77.42l8.5-5.5a.5.5 0 0 0 0-.84l-8.5-5.5A.5.5 0 0 0 4 2.5Z" />
            </svg>
          )}
        </button>
        <div className="flex-1">
          <Segmented<"before" | "after">
            label={t.voice.listen}
            options={[
              { value: "before", label: t.voice.before },
              { value: "after", label: t.voice.after },
            ]}
            value={after ? "after" : "before"}
            onChange={choose}
          />
        </div>
      </div>
      <div className="flex items-center gap-2">
        <input
          type="range"
          min={0}
          max={duration}
          step={0.1}
          value={Math.min(position, duration)}
          onChange={(e) => {
            const v = Number(e.target.value);
            setPosition(v);
            player.current?.seek(v);
          }}
          disabled={status !== "ready"}
          aria-label={t.voice.position}
          className="h-1 flex-1 cursor-pointer accent-accent disabled:cursor-default disabled:opacity-50"
        />
        <span className="w-10 text-right text-[11px] tabular-nums text-subtle">{formatTime(position, false)}</span>
      </div>
      {status === "busy" && <p>{t.voice.preparing}</p>}
      {status === "error" && <p className="text-warning">{t.voice.listenFailed}</p>}
      <p className="text-[11px] text-subtle">{t.voice.listenHint}</p>
    </div>
  );
}

export default memo(VoicePanel);
