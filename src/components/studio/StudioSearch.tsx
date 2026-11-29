"use client";

import { useCallback, useEffect, useState } from "react";
import { button, iconButton } from "@/components/ui/button";
import { IconClose, IconSearch } from "@/components/ui/icons";
import { t } from "@/i18n";
import { useProject } from "@/state/project";
import { useTranscript } from "@/state/transcript";
import { useDismiss } from "@/state/useShortcuts";
import TranscriptSearch, { type TranscriptSearchProps } from "./TranscriptSearch";

/**
 * Recherche du studio : même bouton « Rechercher » et même tiroir que la page Résultats.
 * Une action (retrouver, ouvrir, créer un clip) referme le tiroir pour laisser voir le lecteur.
 */
export default function StudioSearch(props: TranscriptSearchProps) {
  const { state } = useProject();
  const { state: transcript, hasAudio } = useTranscript();
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  useDismiss(open, close, { modal: true });
  // Autre vidéo : le tiroir se ferme.
  useEffect(() => setOpen(false), [state.source]);
  if (!state.source || !hasAudio || transcript.status !== "done") return null;

  const then =
    <A extends unknown[]>(fn?: (...a: A) => void) =>
    (...a: A) => {
      fn?.(...a);
      close();
    };

  return (
    <>
      <button type="button" onClick={() => setOpen(true)} aria-haspopup="dialog" aria-expanded={open} className={button("secondary", "sm")}>
        <IconSearch />
        {t.search.open}
      </button>

      {open && (
        <div className="fixed inset-0 z-40 flex justify-end">
          <button
            type="button"
            tabIndex={-1}
            aria-hidden="true"
            onClick={close}
            className="absolute inset-0 cursor-default bg-canvas/60 backdrop-blur-[2px] animate-fade-in"
          />
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="studio-search-title"
            className="relative flex h-full w-full max-w-md flex-col border-l border-line bg-surface shadow-[var(--shadow-pop)] animate-fade-in"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-line px-4 py-3">
              <h2 id="studio-search-title" className="flex items-center gap-2 font-display text-base font-bold tracking-tight">
                <IconSearch className="h-4 w-4 text-accent" />
                {t.search.title}
              </h2>
              <button type="button" onClick={close} aria-label={t.search.close} title={t.search.close} className={iconButton("sm")}>
                <IconClose className="h-4 w-4" />
              </button>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto p-4 [&_ol]:max-h-none">
              <TranscriptSearch
                {...props}
                autoFocus
                onSeekCurrent={props.onSeekCurrent && then(props.onSeekCurrent)}
                onOpenClip={then(props.onOpenClip)}
                onCreateClip={then(props.onCreateClip)}
              />
            </div>
          </div>
        </div>
      )}
    </>
  );
}
