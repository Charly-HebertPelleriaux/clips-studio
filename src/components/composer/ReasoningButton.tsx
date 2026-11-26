"use client";

import { useEffect, useRef, useState } from "react";
import { IconCheck, IconChevronDown } from "@/components/ui/icons";
import { section, t } from "@/i18n";
import { ANALYSIS_LEVELS, levelAllowed, type AnalysisLevel } from "@/lib/ai/level";
import { visualAllowed } from "@/lib/offer";
import { useAuth } from "@/state/auth";
import { usePreferences } from "@/state/preferences";
import { usePresence } from "@/state/usePresence";

const tx = section("composer");

/** Étiquette de l'offre qui débloque un choix verrouillé. */
const planTag = (plan: "pro" | "ultra") => (
  <span className="shrink-0 rounded-full border border-line px-2 py-0.5 text-[11px] font-semibold text-muted">
    {t.offers.planName(plan, plan)}
  </span>
);

/**
 * Bouton « Réflexion », discret, à gauche de l'envoi : modèle de l'analyse (Auto, Standard,
 * Supérieur, lib/ai/level.ts) et « Analyse approfondie » oui ou non. Sans texte d'aide.
 * Activer l'analyse approfondie vaut accord pour l'envoi des images (préférence visualAnalysis).
 */
export default function ReasoningButton({ disabled = false }: { disabled?: boolean }) {
  const { offer } = useAuth();
  const { preferences, setPreference } = usePreferences();
  const [open, setOpen] = useState(false);
  const presence = usePresence(open);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  // Choix hors de l'offre (Supérieur sans Ultra) : Auto, comme le serveur.
  const current: AnalysisLevel = levelAllowed(preferences.analysisLevel, offer) ? preferences.analysisLevel : "auto";
  const deepAllowed = visualAllowed(offer);
  const deepOn = deepAllowed && preferences.visualAnalysis === "on";

  // Ouvert : focus sur le choix actuel ; clic à côté, Échap ou Tab le referment ; ↑ ↓ parcourent.
  useEffect(() => {
    if (!open) return;
    const items = () =>
      Array.from(root.current?.querySelectorAll<HTMLElement>('[role^="menuitem"]:not([aria-disabled="true"])') ?? []);
    (root.current?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"]') ?? items()[0])?.focus();
    const onDown = (e: MouseEvent) => {
      if (!root.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === "Escape") {
        e.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      }
      if (e.key === "Tab") setOpen(false);
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const list = items();
        const i = list.indexOf(document.activeElement as HTMLElement);
        list[e.key === "ArrowDown" ? (i + 1) % list.length : (i - 1 + list.length) % list.length]?.focus();
      }
    };
    document.addEventListener("mousedown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("mousedown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, [open]);

  const item = "flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left text-sm outline-none transition-colors";
  const name = tx.reasoningLevels[current];
  return (
    <div ref={root} className="relative">
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={tx.reasoningTitle(name)}
        title={tx.reasoning}
        disabled={disabled}
        onClick={() => setOpen((o) => !o)}
        className="inline-flex h-9 items-center gap-1 rounded-full px-2.5 text-sm font-medium text-muted transition-colors hover:bg-raised hover:text-fg aria-expanded:bg-raised aria-expanded:text-fg disabled:opacity-40"
      >
        {name}
        <IconChevronDown className={`h-3.5 w-3.5 transition-transform duration-200 ${open ? "rotate-180" : ""}`} />
      </button>

      {presence.mounted && (
        <div
          role="menu"
          aria-label={tx.reasoning}
          className={`absolute bottom-full right-0 z-50 mb-2 w-60 origin-bottom-right rounded-2xl border border-line-strong bg-surface p-1.5 text-left shadow-[var(--shadow-pop)] ${
            presence.leaving ? "pointer-events-none animate-pop-out" : "animate-pop-in"
          }`}
        >
          {ANALYSIS_LEVELS.map((level) => {
            const allowed = levelAllowed(level, offer);
            const checked = level === current;
            return (
              <button
                key={level}
                type="button"
                role="menuitemradio"
                aria-checked={checked}
                aria-disabled={!allowed}
                tabIndex={-1}
                onClick={() => {
                  if (!allowed) return;
                  setPreference("analysisLevel", level);
                  setOpen(false);
                  trigger.current?.focus();
                }}
                className={`${item} ${allowed ? "text-fg hover:bg-raised focus:bg-raised" : "cursor-not-allowed text-subtle"}`}
              >
                <span className="flex-1 font-medium">{tx.reasoningLevels[level]}</span>
                {checked ? <IconCheck className="h-4 w-4 shrink-0 text-accent" /> : !allowed && planTag("ultra")}
              </button>
            );
          })}
          <div role="separator" className="mx-2 my-1.5 border-t border-line" />
          <button
            type="button"
            role="menuitemcheckbox"
            aria-checked={deepOn}
            aria-disabled={!deepAllowed}
            tabIndex={-1}
            onClick={() => deepAllowed && setPreference("visualAnalysis", deepOn ? "off" : "on")}
            className={`${item} ${deepAllowed ? "text-fg hover:bg-raised focus:bg-raised" : "cursor-not-allowed text-subtle"}`}
          >
            <span className="flex-1 font-medium">{tx.deepAnalysis}</span>
            {deepAllowed ? (
              // Interrupteur dessiné (le rôle et l'état sont portés par l'élément de menu).
              <span
                aria-hidden
                className={`relative h-5 w-9 shrink-0 rounded-full transition-colors ${deepOn ? "bg-accent" : "bg-line-strong"}`}
              >
                <span
                  className={`absolute top-0.5 h-4 w-4 rounded-full bg-white shadow transition-[left] duration-200 ${deepOn ? "left-[18px]" : "left-0.5"}`}
                />
              </span>
            ) : (
              planTag("pro")
            )}
          </button>
        </div>
      )}
    </div>
  );
}
