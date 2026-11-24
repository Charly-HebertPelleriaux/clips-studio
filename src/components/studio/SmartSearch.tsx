"use client";

/**
 * Recherche IA (17 novembre 2026) : retrouver un passage décrit en langage courant, dans une vidéo
 * déjà transcrite. Affichée dans le panneau de recherche de la vidéo (studio et Résultats), à côté
 * de la recherche par mots-clés, gratuite, qui reste distincte.
 *
 * - Aucun appel tant que l'utilisateur ne lance pas la recherche (bouton ou Entrée).
 * - Avant de lancer : le coût est affiché (1 recherche IA, et ce qu'il en reste ce mois-ci), ou
 *   « déjà obtenu » quand la même demande a déjà été faite sur cette vidéo (resservie depuis ce
 *   navigateur, sans appel ni consommation).
 * - Les passages affichés viennent de la transcription (instants, texte) : l'IA ne fait que
 *   désigner des lignes. Son explication est présentée comme telle, et un avertissement rappelle
 *   que la transcription n'indique pas qui parle quand la demande vise une personne.
 * Logique : lib/ai/smart-search.ts ; serveur : supabase/functions/search.
 */
import Link from "next/link";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { button, iconButton } from "@/components/ui/button";
import { IconAlert, IconClose, IconSparkle } from "@/components/ui/icons";
import { getUiLanguage, t } from "@/i18n";
import {
  normalizeSmartQuery,
  runSmartSearch,
  SMART_QUERY_MAX,
  SMART_QUERY_MIN,
  SMART_SEARCH_VERSION,
  smartCacheKey,
  SmartSearchError,
  smartHits,
  smartQueryReady,
  smartSearchLines,
  transcriptStamp,
  type SmartResult,
} from "@/lib/ai/smart-search";
import type { Transcript } from "@/lib/ai/transcript";
import { KNOWN_PLANS, OfferLimitError, remainingSearches, searchBlocker } from "@/lib/offer";
import { loadValue, saveValue, transcriptKey } from "@/lib/storage/transcripts";
import { clipRangeForHit, locateHit } from "@/lib/transcript-search";
import { useAuth } from "@/state/auth";
import { useProject } from "@/state/project";
import { clipSecondsOf } from "@/lib/preferences";
import { useEditingPreferences } from "@/state/useEditingPreferences";
import { HitRow, Note, useHitNavigation } from "./SearchHitRow";
import type { TranscriptSearchProps } from "./TranscriptSearch";

/** Résultat gardé (IndexedDB) : seulement les numéros de lignes contrôlés, la demande et la date. */
interface SavedSearch {
  version: number;
  query: string;
  results: SmartResult[];
  savedAt: number;
}

/** Recherches déjà faites pendant la visite (réponse immédiate, sans relire IndexedDB). */
const memory = new Map<string, SavedSearch>();

async function cached(key: string): Promise<SavedSearch | null> {
  const hit = memory.get(key);
  if (hit) return hit;
  const stored = await loadValue<SavedSearch>(key);
  if (!stored || stored.version !== SMART_SEARCH_VERSION || !Array.isArray(stored.results)) return null;
  memory.set(key, stored);
  return stored;
}

type Status =
  | { kind: "idle" }
  | { kind: "running" }
  | { kind: "error"; message: string; offer: boolean };

export default function SmartSearch({
  currentClipId = null,
  onSeekCurrent,
  onOpenClip,
  onCreateClip,
  onPreviewPlay,
  autoFocus = false,
  transcript,
}: TranscriptSearchProps & { transcript: Transcript }) {
  const { state: project } = useProject();
  /** Durée des clips créés depuis un résultat : celle des Préférences › IA. */
  const length = clipSecondsOf(useEditingPreferences());
  const { clips, source } = project;
  const { status: authStatus, offer, requireAccount, refreshOffer } = useAuth();
  const words = transcript.words;
  // Lignes numérotées (phrases + sons repérés), préparées une fois par transcription.
  const lines = useMemo(() => smartSearchLines(words, transcript.sounds, transcript.loudness), [words, transcript.sounds, transcript.loudness]);
  const videoKey = source ? transcriptKey(source.file, source.info.duration) : null;
  const stamp = transcriptStamp(transcript);
  const ui = getUiLanguage();
  const keyFor = useCallback((q: string) => (videoKey ? smartCacheKey(videoKey, stamp, ui, q) : null), [videoKey, stamp, ui]);

  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  /** Dernière recherche affichée (demande, résultats, resservie depuis le cache ou non). */
  const [shown, setShown] = useState<{ query: string; results: SmartResult[]; fromCache: boolean } | null>(null);
  /** La demande en cours de frappe a-t-elle déjà été faite (résultat gardé) ? Lu en local, gratuit. */
  const [known, setKnown] = useState<string | null>(null);
  /**
   * Numéro de la recherche en cours. Une recherche lancée n'est jamais interrompue : elle est déjà
   * comptée, son résultat est donc gardé (cache) même si l'utilisateur change de vidéo ou de page ;
   * il n'est simplement pas affiché s'il ne correspond plus à ce qui est ouvert.
   */
  const run = useRef(0);

  // Autre vidéo ou autre transcription : on repart de zéro.
  useEffect(() => {
    run.current++;
    setShown(null);
    setStatus({ kind: "idle" });
  }, [videoKey, stamp]);

  useEffect(() => {
    const key = smartQueryReady(query) ? keyFor(query) : null;
    if (!key) {
      setKnown(null);
      return;
    }
    let live = true;
    const id = window.setTimeout(() => {
      void cached(key).then((hit) => {
        if (live) setKnown(hit ? key : null);
      });
    }, 250);
    return () => {
      live = false;
      window.clearTimeout(id);
    };
  }, [query, keyFor]);

  const hits = useMemo(() => (shown ? smartHits(shown.results, lines, words) : []), [shown, lines, words]);
  const { active, preview, setPreview, go } = useHitNavigation(hits, clips, currentClipId, onSeekCurrent);

  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    if (autoFocus) inputRef.current?.focus();
  }, [autoFocus]);

  const signedIn = authStatus === "signed-in";
  const blocked = signedIn && offer ? searchBlocker(offer) : null;
  const running = status.kind === "running";
  const ready = smartQueryReady(query);
  const queryKey = ready ? keyFor(query) : null;
  const isKnown = queryKey !== null && known === queryKey;

  const submit = async () => {
    if (running) return;
    const clean = normalizeSmartQuery(query);
    if (!smartQueryReady(clean)) {
      setStatus({ kind: "error", message: t.smartSearch.tooShort(SMART_QUERY_MIN), offer: false });
      return;
    }
    const key = keyFor(clean);
    if (!key || !source) return;
    // Demande identique déjà faite sur cette transcription : resservie, sans appel ni consommation.
    const previous = await cached(key);
    if (previous) {
      setStatus({ kind: "idle" });
      setShown({ query: previous.query, results: previous.results, fromCache: true });
      return;
    }
    if (!signedIn) {
      requireAccount(t.smartSearch.signInReason);
      return;
    }
    if (blocked) {
      setStatus({ kind: "error", message: blocked, offer: true });
      return;
    }
    const id = ++run.current;
    setStatus({ kind: "running" });
    try {
      const results = await runSmartSearch({
        lines,
        query: clean,
        duration: source.info.duration,
        language: transcript.language === "fr" || transcript.language === "en" ? transcript.language : null,
        ui,
      });
      const saved: SavedSearch = { version: SMART_SEARCH_VERSION, query: clean, results, savedAt: Date.now() };
      memory.set(key, saved);
      void saveValue(key, saved);
      if (id !== run.current) return;
      setKnown(key);
      setShown({ query: clean, results, fromCache: false });
      setStatus({ kind: "idle" });
    } catch (e) {
      if (id !== run.current) return;
      const offerLimit = e instanceof OfferLimitError;
      const message = e instanceof SmartSearchError || offerLimit ? e.message : t.smartSearch.down;
      if (!(e instanceof SmartSearchError) && !offerLimit) console.error(e);
      setStatus({ kind: "error", message, offer: offerLimit });
    } finally {
      // Jauge à jour (recherche comptée, ou rendue après un échec).
      void refreshOffer();
    }
  };

  const inputId = useId();
  const costId = useId();
  const duration = source?.info.duration ?? 0;
  const freeSearches = KNOWN_PLANS.find((p) => p.id === "free")?.aiSearchesPerMonth ?? 0;
  const unverified = hits.some((h) => h.speaker === "unverified");

  let cost: string;
  if (isKnown) cost = t.smartSearch.costCached;
  else if (!signedIn) cost = t.smartSearch.signInNote(freeSearches);
  else if (offer) cost = `${t.smartSearch.cost(remainingSearches(offer), offer.aiSearchesPerMonth)} ${t.smartSearch.costNote}`;
  else cost = t.smartSearch.costNote;

  return (
    <div>
      <p className="mb-2.5 text-xs leading-relaxed text-muted">{t.smartSearch.intro}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <label htmlFor={inputId} className="sr-only">
          {t.smartSearch.label}
        </label>
        <div className="relative">
          <IconSparkle className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-accent" />
          <input
            ref={inputRef}
            id={inputId}
            type="text"
            value={query}
            maxLength={SMART_QUERY_MAX}
            autoComplete="off"
            enterKeyHint="search"
            placeholder={t.smartSearch.placeholder}
            aria-describedby={costId}
            disabled={running}
            onChange={(e) => {
              setQuery(e.target.value);
              if (status.kind === "error") setStatus({ kind: "idle" });
            }}
            className="h-10 w-full rounded-xl border border-line bg-canvas/60 pl-9 pr-9 text-sm text-fg outline-none placeholder:text-subtle focus:border-accent/60 disabled:opacity-60"
          />
          {query && !running && (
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

        {!query && !shown && (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {t.smartSearch.examples.map((ex) => (
              <button
                key={ex}
                type="button"
                title={t.smartSearch.exampleTitle}
                onClick={() => {
                  setQuery(ex);
                  inputRef.current?.focus();
                }}
                className="rounded-full border border-line px-2.5 py-1 text-[12px] text-muted transition-colors hover:border-line-strong hover:text-fg"
              >
                {ex}
              </button>
            ))}
          </div>
        )}

        <div className="mt-2.5 flex flex-wrap items-center gap-2">
          {!signedIn && !isKnown ? (
            <button type="button" onClick={() => requireAccount(t.smartSearch.signInReason)} className={button("secondary", "sm")}>
              {t.smartSearch.signIn}
            </button>
          ) : (
            <button
              type="submit"
              disabled={running || !ready || (Boolean(blocked) && !isKnown)}
              className={button(isKnown ? "secondary" : "primary", "sm")}
            >
              <IconSparkle className="h-3.5 w-3.5" />
              {isKnown ? t.smartSearch.submitCached : t.smartSearch.submit}
            </button>
          )}
        </div>
        <p id={costId} className="mt-2 text-[11px] leading-snug text-subtle">
          {blocked && !isKnown ? (
            <>
              {blocked}{" "}
              <Link href="/offres" className="font-semibold text-accent hover:underline">
                {t.smartSearch.seeOffers}
              </Link>
            </>
          ) : (
            cost
          )}
        </p>
      </form>

      <div className="mt-3" aria-live="polite">
        {running && <Note text={t.smartSearch.running} spinner />}
        {status.kind === "error" && (
          <p role="alert" className="flex items-start gap-2 text-[13px] text-danger">
            <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>
              {status.message}
              {status.offer && (
                <>
                  {" "}
                  <Link href="/offres" className="font-semibold text-accent hover:underline">
                    {t.smartSearch.seeOffers}
                  </Link>
                </>
              )}
            </span>
          </p>
        )}
        {shown && !running && (
          <div className="space-y-1">
            <p className="text-xs text-subtle">
              <span className="text-muted">{t.smartSearch.query(shown.query)}</span>
              {" · "}
              {hits.length ? t.smartSearch.count(hits.length) : t.smartSearch.none}
            </p>
            {shown.fromCache && <p className="text-[11px] text-subtle">{t.smartSearch.fromCache}</p>}
            {unverified && (
              <p className="flex items-start gap-1.5 rounded-lg border border-warning/30 bg-warning/[0.06] px-2.5 py-1.5 text-[12px] leading-snug text-warning">
                <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {t.smartSearch.speakerUnverified}
              </p>
            )}
          </div>
        )}
      </div>

      {shown && !running && hits.length > 0 && (
        <ol className="mt-2 max-h-[26rem] space-y-1.5 overflow-y-auto pr-0.5">
          {hits.map((hit, i) => (
            <HitRow
              key={`${hit.lineFrom}-${hit.lineTo}`}
              index={i}
              hit={hit}
              active={i === active}
              previewOpen={preview === i}
              content={
                <>
                  <span className="mt-1.5 flex flex-wrap gap-1">
                    <span
                      className={`rounded-full px-1.5 py-px text-[10px] font-semibold ${
                        hit.fit === "exact" ? "bg-accent/15 text-accent" : "bg-raised text-muted"
                      }`}
                    >
                      {hit.fit === "exact" ? t.smartSearch.exact : t.smartSearch.close}
                    </span>
                    {[...new Set(hit.sounds)].map((s) => (
                      <span key={s} className="rounded-full bg-raised px-1.5 py-px text-[10px] font-semibold text-muted">
                        {t.smartSearch.sounds[s]}
                      </span>
                    ))}
                  </span>
                  {hit.text && <span className="mt-1 line-clamp-3 block text-[13px] leading-snug text-fg">{hit.text}</span>}
                  {hit.why && (
                    <span className="mt-1 block text-[12px] leading-snug text-subtle">
                      <span className="font-semibold">{t.smartSearch.why}</span> {hit.why}
                    </span>
                  )}
                </>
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
          ))}
        </ol>
      )}
    </div>
  );
}
