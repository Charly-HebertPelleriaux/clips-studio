"use client";

/**
 * Recadrage simple réglé à la main (position du cadre, cadrage animé par points, recadrage
 * automatique qui suit les visages : `AutoFraming`).
 *
 * MASQUÉ depuis le 12 novembre 2026 : tous les clips sont en 9:16 avec le montage automatique,
 * l'option a été retirée de l'interface. Le code est gardé pour pouvoir la réafficher : il suffit
 * de remettre `<FramingPanel clip={clip} info={info} time={time} onChange={onChange} onSeek={onSeek} />`
 * dans ClipEditor (sans montage automatique : `!clip.composition`) et de rendre la zone de
 * l'aperçu déplaçable (`onPositionChange` de PreviewStage).
 */
import { button, fieldLabel } from "@/components/ui/button";
import { IconClose, IconPlus } from "@/components/ui/icons";
import { addKeyframe, clamp, framingAt, removeKeyframe, setFramingAt, type Clip } from "@/lib/edit-plan";
import { computeCrop } from "@/lib/video/crop";
import type { VideoInfo } from "@/lib/video/probe";
import { formatTime } from "@/lib/time";
import AutoFraming from "./AutoFraming";

export default function FramingPanel({
  clip,
  info,
  time,
  onChange,
  onSeek,
}: {
  clip: Clip;
  info: VideoInfo;
  time: number;
  onChange: (patch: Partial<Clip>) => void;
  onSeek: (time: number) => void;
}) {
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

  return (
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
  );
}
