"use client";

/**
 * Recherche dans la transcription de la vidéo ouverte (16 novembre 2026) : retrouver un mot, une
 * expression ou une phrase, l'écouter, l'ouvrir dans son clip ou en faire un nouveau clip.
 *
 * Utilisée à deux endroits, sans page à part :
 * - studio : sous la timeline (« Retrouver » place la lecture du clip ouvert sur le passage) ;
 * - Résultats : tiroir ouvert par le bouton « Rechercher » de l'en-tête.
 *
 * Tout repose sur la transcription déjà gardée dans ce navigateur (IndexedDB) : aucun appel aux
 * services d'IA, fonctionne hors ligne. La vidéo n'est pas lue pour chercher ; pour écouter un
 * passage hors du clip ouvert, un petit lecteur la lit à partir de cet instant seulement (le
 * navigateur ne charge que ce qu'il joue). Logique (pure, testée) : lib/transcript-search.ts.
 */
import { memo, useCallback, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { button, iconButton } from "@/components/ui/button";
import { IconClose, IconPencil, IconPlayFill, IconPlus, IconSearch, IconSpinner } from "@/components/ui/icons";
import { t } from "@/i18n";
import { claimPlayback } from "@/lib/playback";
import { formatTime } from "@/lib/time";
import {
  buildSearchIndex,
  clipRangeForHit,
  hitExcerpt,
  locateHit,
  MIN_QUERY_CHARS,
  searchTranscript,
  type SearchHit,
} from "@/lib/transcript-search";
import { useProject } from "@/state/project";
import { useTranscript } from "@/state/transcript";

export interface TranscriptSearchProps {
  /** Clip ouvert dans le studio ; absent sur la page Résultats. */
  currentClipId?: string | null;
  /** Studio : placer la lecture du clip ouvert sur cet instant (secondes de la vidéo source). */
  onSeekCurrent?: (at: number) => void;
  /** Ouvrir un clip existant sur ce passage. */
  onOpenClip: (clipId: string, at: number) => void;
  /** Créer un clip de 15 à 45 s autour du passage (bornes déjà calculées), puis l'ouvrir. */
  onCreateClip: (range: { start: number; end: number }, at: number) => void;
  /** Un lecteur de cette recherche démarre : l'autre lecteur de la page doit s'arrêter. */
  onPreviewPlay?: () => void;
  /** Placer le curseur dans le champ à l'ouverture (tiroir des Résultats). */
  autoFocus?: boolean;
}

function TranscriptSearch({ currentClipId = null, onSeekCurrent, onOpenClip, onCreateClip, onPreviewPlay, autoFocus = false }: TranscriptSearchProps) {
  const { state: transcript, hasAudio } = useTranscript();
  const { state: project } = useProject();
  const { clips, source } = project;
  const words = transcript.status === "done" ? transcript.transcript.words : null;
  // Préparée une fois par transcription (quelques millisecondes, même pour plusieurs heures).
  const index = useMemo(() => (words ? buildSearchIndex(words) : null), [words]);

  const [query, setQuery] = useState("");
  // La liste suit la frappe sans la ralentir (recalculée quand le navigateur a le temps).
  const deferred = useDeferredValue(query);
  const result = useMemo(() => (index ? searchTranscript(index, deferred) : null), [index, deferred]);
  const hits = result?.hits ?? [];

  /** Résultat mis en avant (flèches du clavier) et résultat dont l'aperçu est ouvert. */
  const [active, setActive] = useState(0);
  const [preview, setPreview] = useState<number | null>(null);
  useEffect(() => {
    setActive(0);
    setPreview(null);
  }, [result]);

  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-hit="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const inputId = useId();
  const statusId = useId();
  const duration = source?.info.duration ?? 0;

  /** « Retrouver » : dans le clip ouvert, la lecture s'y place ; ailleurs, aperçu du passage. */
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

  let body;
  if (!hasAudio) body = <Note text={t.search.noAudio} />;
  else if (transcript.status === "loading") body = <Note text={t.search.loading} spinner />;
  else if (transcript.status === "running") body = <Note text={t.search.running} spinner />;
  else if (!words) body = <Note text={t.search.missing} />;
  else if (words.length === 0) body = <Note text={t.search.noSpeech} />;

  return (
    <div>
      {!body && (
        <>
          <label htmlFor={inputId} className="sr-only">
            {t.search.label}
          </label>
          <div className="relative">
            <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
            <input
              id={inputId}
              type="search"
              value={query}
              autoFocus={autoFocus}
              autoComplete="off"
              spellCheck={false}
              enterKeyHint="search"
              placeholder={t.search.placeholder}
              aria-describedby={statusId}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => {
                if (!hits.length) return;
                if (e.key === "ArrowDown") {
                  e.preventDefault();
                  setActive((a) => Math.min(hits.length - 1, a + 1));
                } else if (e.key === "ArrowUp") {
                  e.preventDefault();
                  setActive((a) => Math.max(0, a - 1));
                } else if (e.key === "Enter") {
                  e.preventDefault();
                  go(active);
                }
              }}
              className="h-10 w-full rounded-xl border border-line bg-canvas/60 pl-9 pr-9 text-sm text-fg outline-none placeholder:text-subtle focus:border-accent/60 [&::-webkit-search-cancel-button]:hidden"
            />
            {query && (
              <button
                type="button"
                onClick={() => setQuery("")}
                aria-label={t.search.clear}
                title={t.search.clear}
                className={iconButton("sm", "absolute right-1.5 top-1/2 -translate-y-1/2")}
              >
                <IconClose className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
          <p id={statusId} aria-live="polite" className="mt-2 text-xs text-subtle">
            {!query.trim()
              ? t.search.hint
              : !result?.query
                ? t.search.tooShort(MIN_QUERY_CHARS)
                : result.total === 0
                  ? t.search.none(query.trim())
                  : result.total > hits.length
                    ? t.search.countCapped(hits.length, result.total)
                    : t.search.count(result.total)}
          </p>
        </>
      )}
      {body}

      {words && hits.length > 0 && (
        <ol ref={listRef} className="mt-2 max-h-[26rem] space-y-1.5 overflow-y-auto pr-0.5">
          {hits.map((hit, i) => (
            <HitRow
              key={`${hit.from}-${hit.to}`}
              index={i}
              hit={hit}
              active={i === active}
              previewOpen={preview === i}
              words={words}
              place={locateHit(hit.start, clips)}
              currentClipId={currentClipId}
              room={clipRangeForHit(hit, words, duration, clips)}
              url={source?.url ?? null}
              onGo={go}
              onOpenClip={onOpenClip}
              onCreateClip={onCreateClip}
              onPreviewPlay={onPreviewPlay}
              onClosePreview={() => setPreview(null)}
            />
          ))}
        </ol>
      )}
    </div>
  );
}

function Note({ text, spinner = false }: { text: string; spinner?: boolean }) {
  return (
    <p className="flex items-start gap-2 text-[13px] text-muted" aria-live="polite">
      {spinner && <IconSpinner className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent" />}
      {text}
    </p>
  );
}

function HitRow({
  index,
  hit,
  active,
  previewOpen,
  words,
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
  words: Parameters<typeof hitExcerpt>[0];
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
  const excerpt = hitExcerpt(words, hit);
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
      className={`rounded-xl border p-2.5 transition-colors ${active ? "border-accent/50 bg-accent/[0.05]" : "border-line bg-raised/30"}`}
    >
      <button
        type="button"
        onClick={() => onGo(index)}
        title={inCurrent ? t.search.goInClip : t.search.goTitle}
        className="block w-full rounded-md text-left outline-none ring-accent focus-visible:ring-2"
      >
        <span className="flex flex-wrap items-baseline gap-x-2 text-xs tabular-nums text-subtle">
          <span className="font-semibold text-fg">
            {hit.end === null ? formatTime(hit.start) : t.search.range(formatTime(hit.start), formatTime(hit.end))}
          </span>
          {where && <span className={place.kind === "clip" && place.removed ? "text-warning" : ""}>{where}</span>}
        </span>
        <span className="mt-1 block text-[13px] leading-snug text-muted">
          {excerpt.more.before && "… "}
          {excerpt.before && `${excerpt.before} `}
          <mark className="rounded bg-accent/20 px-0.5 font-semibold text-fg">{excerpt.match}</mark>
          {excerpt.after && ` ${excerpt.after}`}
          {excerpt.more.after && " …"}
        </span>
      </button>

      {previewOpen && url && <PassagePreview url={url} from={hit.start} to={hit.end ?? hit.start} onPlay={onPreviewPlay} />}

      <div className="mt-2 flex flex-wrap gap-1.5">
        <button type="button" onClick={() => onGo(index)} className={button(previewOpen ? "ghost" : "secondary", "sm", "h-7 px-2.5 text-xs")}>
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
            className={button("ghost", "sm", "h-7 px-2.5 text-xs")}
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
            className={button("ghost", "sm", "h-7 px-2.5 text-xs")}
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
      className="mt-2 aspect-video w-full rounded-lg bg-black object-contain"
    />
  );
}

/** Mémorisé : dans le studio, la page se redessine à chaque image pendant la lecture. */
export default memo(TranscriptSearch);
