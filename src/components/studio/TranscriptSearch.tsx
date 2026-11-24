"use client";

/**
 * Recherche dans la vidéo ouverte, sans page à part. Deux modes bien séparés :
 *
 * - **Mots-clés · gratuit** (16 novembre 2026) : retrouver un mot, une expression ou une phrase.
 *   Tout repose sur la transcription déjà gardée dans ce navigateur (IndexedDB) : aucun appel aux
 *   services d'IA, fonctionne hors ligne. Logique (pure, testée) : lib/transcript-search.ts.
 * - **Recherche IA** (17 novembre 2026) : décrire le passage en langage courant (« le moment où je
 *   parle du prix »). Un appel à l'IA seulement quand l'utilisateur lance la recherche, compté dans
 *   les recherches IA du mois. Voir SmartSearch.tsx et lib/ai/smart-search.ts.
 *
 * Utilisée à deux endroits :
 * - studio : sous la timeline (« Retrouver » place la lecture du clip ouvert sur le passage) ;
 * - Résultats : tiroir ouvert par le bouton « Rechercher » de l'en-tête.
 *
 * La vidéo n'est pas lue pour chercher ; pour écouter un passage hors du clip ouvert, un petit
 * lecteur la lit à partir de cet instant seulement (le navigateur ne charge que ce qu'il joue).
 */
import { memo, useDeferredValue, useEffect, useId, useMemo, useRef, useState } from "react";
import { iconButton } from "@/components/ui/button";
import { IconClose, IconSearch } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import type { TranscriptWord } from "@/lib/ai/transcript";
import {
  buildSearchIndex,
  clipRangeForHit,
  hitExcerpt,
  locateHit,
  MIN_QUERY_CHARS,
  searchTranscript,
} from "@/lib/transcript-search";
import { useProject } from "@/state/project";
import { clipSecondsOf } from "@/lib/preferences";
import { useEditingPreferences } from "@/state/useEditingPreferences";
import { useTranscript } from "@/state/transcript";
import { HitRow, Note, useHitNavigation } from "./SearchHitRow";
import SmartSearch from "./SmartSearch";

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

type Mode = "keywords" | "ai";
/** Dernier mode choisi pendant la visite (studio et Résultats partagent ce choix). */
let lastMode: Mode = "keywords";

function TranscriptSearch(props: TranscriptSearchProps) {
  const { state: transcript, hasAudio } = useTranscript();
  const words = transcript.status === "done" ? transcript.transcript.words : null;
  const [mode, setModeState] = useState<Mode>(lastMode);
  /** Mode choisi par l'utilisateur (et non à l'affichage) : le champ du mode reçoit le curseur. */
  const [switched, setSwitched] = useState(false);
  const setMode = (m: Mode) => {
    lastMode = m;
    setModeState(m);
    setSwitched(true);
  };

  let note = null;
  if (!hasAudio) note = <Note text={t.search.noAudio} />;
  else if (transcript.status === "loading") note = <Note text={t.search.loading} spinner />;
  else if (transcript.status === "running") note = <Note text={t.search.running} spinner />;
  else if (!words || transcript.status !== "done") note = <Note text={t.search.missing} />;
  else if (words.length === 0) note = <Note text={t.search.noSpeech} />;
  if (note || !words || transcript.status !== "done") return <div>{note}</div>;

  return (
    <div>
      <div className="mb-3">
        <Segmented
          label={t.smartSearch.modeLabel}
          value={mode}
          onChange={setMode}
          options={[
            { value: "keywords", label: t.smartSearch.keywords },
            { value: "ai", label: t.smartSearch.ai },
          ]}
        />
      </div>
      {/* Les deux modes restent montés : chacun garde sa recherche quand on passe de l'un à l'autre. */}
      <div hidden={mode !== "keywords"}>
        <KeywordSearch {...props} words={words} autoFocus={mode === "keywords" && (props.autoFocus || switched)} />
      </div>
      <div hidden={mode !== "ai"}>
        <SmartSearch {...props} transcript={transcript.transcript} autoFocus={mode === "ai" && (props.autoFocus || switched)} />
      </div>
    </div>
  );
}

/** Recherche par mots-clés : locale, gratuite, à chaque frappe. */
function KeywordSearch({
  currentClipId = null,
  onSeekCurrent,
  onOpenClip,
  onCreateClip,
  onPreviewPlay,
  autoFocus = false,
  words,
}: TranscriptSearchProps & { words: TranscriptWord[] }) {
  const { state: project } = useProject();
  /** Durée des clips créés depuis un résultat : celle des Préférences › IA. */
  const length = clipSecondsOf(useEditingPreferences());
  const { clips, source } = project;
  // Préparée une fois par transcription (quelques millisecondes, même pour plusieurs heures).
  const index = useMemo(() => buildSearchIndex(words), [words]);

  const [query, setQuery] = useState("");
  // La liste suit la frappe sans la ralentir (recalculée quand le navigateur a le temps).
  const deferred = useDeferredValue(query);
  const result = useMemo(() => searchTranscript(index, deferred), [index, deferred]);
  const hits = result.hits;
  const { active, setActive, preview, setPreview, go } = useHitNavigation(hits, clips, currentClipId, onSeekCurrent);

  const listRef = useRef<HTMLOListElement>(null);
  useEffect(() => {
    listRef.current?.querySelector<HTMLElement>(`[data-hit="${active}"]`)?.scrollIntoView({ block: "nearest" });
  }, [active]);

  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const inputId = useId();
  const statusId = useId();
  const duration = source?.info.duration ?? 0;

  return (
    <div>
      <label htmlFor={inputId} className="sr-only">
        {t.search.label}
      </label>
      <div className="relative">
        <IconSearch className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-subtle" />
        <input
          ref={inputRef}
          id={inputId}
          type="search"
          value={query}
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
          : !result.query
            ? t.search.tooShort(MIN_QUERY_CHARS)
            : result.total === 0
              ? t.search.none(query.trim())
              : result.total > hits.length
                ? t.search.countCapped(hits.length, result.total)
                : t.search.count(result.total)}
      </p>

      {hits.length > 0 && (
        <ol ref={listRef} className="mt-2 max-h-[26rem] space-y-1.5 overflow-y-auto pr-0.5">
          {hits.map((hit, i) => {
            const excerpt = hitExcerpt(words, hit);
            return (
              <HitRow
                key={`${hit.from}-${hit.to}`}
                index={i}
                hit={hit}
                active={i === active}
                previewOpen={preview === i}
                content={
                  <span className="mt-1 block text-[13px] leading-snug text-muted">
                    {excerpt.more.before && "… "}
                    {excerpt.before && `${excerpt.before} `}
                    <mark className="rounded bg-accent/20 px-0.5 font-semibold text-fg">{excerpt.match}</mark>
                    {excerpt.after && ` ${excerpt.after}`}
                    {excerpt.more.after && " …"}
                  </span>
                }
                place={locateHit(hit.start, clips)}
                currentClipId={currentClipId}
                room={clipRangeForHit(hit, words, duration, clips, length)}
                url={source?.url ?? null}
                onGo={go}
                onOpenClip={onOpenClip}
                onCreateClip={onCreateClip}
                onPreviewPlay={onPreviewPlay}
                onClosePreview={() => setPreview(null)}
              />
            );
          })}
        </ol>
      )}
    </div>
  );
}

/** Mémorisé : dans le studio, la page se redessine à chaque image pendant la lecture. */
export default memo(TranscriptSearch);
