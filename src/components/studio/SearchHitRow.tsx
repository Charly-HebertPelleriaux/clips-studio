"use client";

/**
 * Éléments communs aux deux recherches de la vidéo (mots-clés et recherche IA) : une ligne de
 * résultat avec ses actions (Retrouver, Ouvrir le clip N, Créer un clip), le petit lecteur d'aperçu
 * et la navigation entre résultats. Extrait de TranscriptSearch.tsx le 17 novembre 2026.
 */
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { button } from "@/components/ui/button";
import { IconClose, IconPencil, IconPlayFill, IconPlus, IconSpinner } from "@/components/ui/icons";
import { t } from "@/i18n";
import type { Clip } from "@/lib/edit-plan";
import { claimPlayback } from "@/lib/playback";
import { formatTime } from "@/lib/time";
import { locateHit, type SearchHit } from "@/lib/transcript-search";

export function Note({ text, spinner = false, children }: { text: string; spinner?: boolean; children?: ReactNode }) {
  return (
    <p className="flex items-start gap-2 text-ui text-muted" aria-live="polite">
      {spinner && <IconSpinner className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />}
      <span>
        {text}
        {children}
      </span>
    </p>
  );
}

/**
 * Résultat mis en avant (flèches du clavier), aperçu ouvert, et « Retrouver » : dans le clip ouvert
 * du studio, la lecture s'y place ; ailleurs, l'aperçu du passage s'ouvre (ou se ferme).
 */
export function useHitNavigation(
  hits: readonly SearchHit[],
  clips: readonly Clip[],
  currentClipId: string | null,
  onSeekCurrent?: (at: number) => void,
) {
  const [active, setActive] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  useEffect(() => {
    setActive(0);
    setPreview(null);
  }, [hits]);
  const go = useCallback(
    (i: number) => {
      const hit = hits[i];
      if (!hit) return;
      setActive(i);
      const place = locateHit(hit.start, clips);
      if (onSeekCurrent && place.kind === "clip" && place.clipId === currentClipId) {
        setPreview(null);
        onSeekCurrent(place.resume);
        return;
      }
      setPreview((p) => (p === i ? null : i));
    },
    [hits, clips, currentClipId, onSeekCurrent],
  );
  return { active, setActive, preview, setPreview, go };
}

export function HitRow({
  index,
  hit,
  active,
  previewOpen,
  content,
  place,
  currentClipId,
  room,
  url,
  onGo,
  onOpenClip,
  onCreateClip,
  onPreviewPlay,
  onClosePreview,
}: {
  index: number;
  hit: SearchHit;
  active: boolean;
  previewOpen: boolean;
  /** Texte du résultat (extrait surligné, ou passage trouvé par l'IA). */
  content: ReactNode;
  place: ReturnType<typeof locateHit>;
  currentClipId: string | null;
  room: { start: number; end: number } | null;
  url: string | null;
  onGo: (i: number) => void;
  onOpenClip: (clipId: string, at: number) => void;
  onCreateClip: (range: { start: number; end: number }, at: number) => void;
  onPreviewPlay?: () => void;
  onClosePreview: () => void;
}) {
  const inCurrent = place.kind === "clip" && place.clipId === currentClipId;
  const where =
    place.kind !== "clip"
      ? null
      : place.removed
        ? inCurrent
          ? t.search.removedHere
          : t.search.removed(place.number)
        : inCurrent
          ? t.search.inThisClip(formatTime(place.output))
          : t.search.inClip(place.number, formatTime(place.output));
  return (
    <li
      data-hit={index}
      className={`rounded-field border p-2.5 transition-colors ${active ? "border-accent/50 bg-accent/[0.05]" : "border-line bg-raised/30"}`}
    >
      <button
        type="button"
        onClick={() => onGo(index)}
        title={inCurrent ? t.search.goInClip : t.search.goTitle}
        className="block w-full rounded-control text-left outline-none ring-accent focus-visible:ring-2"
      >
        <span className="flex flex-wrap items-baseline gap-x-2 text-caption tabular-nums text-subtle">
          <span className="font-semibold text-fg">
            {hit.end === null ? formatTime(hit.start) : t.search.range(formatTime(hit.start), formatTime(hit.end))}
          </span>
          {where && <span className={place.kind === "clip" && place.removed ? "text-warning" : ""}>{where}</span>}
        </span>
        {content}
      </button>

      {previewOpen && url && <PassagePreview url={url} from={hit.start} to={hit.end ?? hit.start} onPlay={onPreviewPlay} />}

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" onClick={() => onGo(index)} className={button(previewOpen ? "ghost" : "secondary", "sm", "h-7 px-2.5 text-caption")}>
          {previewOpen ? <IconClose className="h-3 w-3" /> : <IconPlayFill className="h-3 w-3" />}
          {previewOpen ? t.search.hidePreview : t.search.go}
        </button>
        {place.kind === "clip" && !inCurrent && (
          <button
            type="button"
            onClick={() => {
              onClosePreview();
              onOpenClip(place.clipId, place.resume);
            }}
            className={button("ghost", "sm", "h-7 px-2.5 text-caption")}
          >
            <IconPencil className="h-3 w-3" />
            {t.search.openClip(place.number)}
          </button>
        )}
        {place.kind === "outside" && (
          <button
            type="button"
            disabled={!room}
            title={room ? t.search.createTitle(Math.round(room.end - room.start)) : t.search.noRoom}
            onClick={() => {
              if (!room) return;
              onClosePreview();
              onCreateClip(room, hit.start);
            }}
            className={button("ghost", "sm", "h-7 px-2.5 text-caption")}
          >
            <IconPlus className="h-3 w-3" />
            {t.search.create}
          </button>
        )}
      </div>
    </li>
  );
}

/** Marge avant et après le passage écouté (contexte). */
const LEAD = 1;
const TAIL = 1.5;

/**
 * Petit lecteur de la vidéo source, ouvert sur demande pour un seul passage : il démarre un peu
 * avant et s'arrête un peu après (la suite reste disponible avec ses commandes).
 */
function PassagePreview({ url, from, to, onPlay }: { url: string; from: number; to: number; onPlay?: () => void }) {
  const ref = useRef<HTMLVideoElement>(null);
  const onPlayRef = useRef(onPlay);
  onPlayRef.current = onPlay;
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    const stopAt = to + TAIL;
    let stopped = false;
    const start = () => {
      v.currentTime = Math.max(0, from - LEAD);
      v.play().catch((e: unknown) => {
        if ((e as { name?: string } | null)?.name !== "AbortError") console.error(e);
      });
    };
    const onTime = () => {
      if (!stopped && v.currentTime >= stopAt) {
        stopped = true;
        v.pause();
      }
    };
    const played = () => {
      claimPlayback(v);
      onPlayRef.current?.();
    };
    v.addEventListener("timeupdate", onTime);
    v.addEventListener("play", played);
    if (v.readyState >= 1) start();
    else v.addEventListener("loadedmetadata", start, { once: true });
    return () => {
      v.removeEventListener("timeupdate", onTime);
      v.removeEventListener("play", played);
      v.removeEventListener("loadedmetadata", start);
      v.pause();
    };
  }, [url, from, to]);
  return (
    <video
      ref={ref}
      src={url}
      controls
      playsInline
      preload="metadata"
      className="mt-2 aspect-video w-full rounded-control bg-band object-contain"
    />
  );
}
