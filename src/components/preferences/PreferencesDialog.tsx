"use client";

/**
 * Fenêtre « Préférences de montage » (bouton à côté de « + Importer » sur l'accueil, et
 * Paramètres › Montage). Catégories (Cadrage, IA, Brand Kit, Audio, Contenu) en onglets ; en haut, la portée :
 * « Toutes mes vidéos » (préférences générales, gardées dans le compte) ou « Cette vidéo »
 * (vidéos ajoutées et pas encore analysées, ou projet ouvert) : réglages propres, sans toucher aux
 * préférences générales. Tout est appliqué dès le changement (aucun bouton Enregistrer).
 *
 * Fenêtre modale, comme celle de connexion : Échap ou un clic à côté la ferment, Tab tourne dedans,
 * le focus revient ensuite à l'élément qui l'avait.
 */
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { button, iconButton } from "@/components/ui/button";
import { IconClose, IconSliders } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import type { EditingOverride } from "@/lib/preferences";
import { fileOverride, setFileOverride } from "@/lib/video-preferences";
import { useAuth } from "@/state/auth";
import { usePreferences } from "@/state/preferences";
import { useProject } from "@/state/project";
import { usePresence } from "@/state/usePresence";
import { useDismiss } from "@/state/useShortcuts";
import BrandSettings from "./BrandSettings";
import EditingSettings, { type PrefsSection } from "./EditingSettings";
import { ScopeProvider, useGeneralScope, useVideoScope } from "./scope";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';
const SECTIONS: PrefsSection[] = ["framing", "ai", "brand", "audio", "content"];

export function PreferencesDialog({
  leaving,
  onClose,
  files = [],
}: {
  leaving: boolean;
  onClose: () => void;
  /** Vidéos ajoutées sur l'accueil, pas encore analysées (portée « Cette vidéo »). */
  files?: readonly File[];
}) {
  const { status } = useAuth();
  const { theme } = usePreferences();
  const { state, setPrefsOverride } = useProject();
  const dialog = useRef<HTMLDivElement>(null);
  const titleId = useId();

  // Vidéo concernée par « Cette vidéo » : les fichiers ajoutés, sinon le projet ouvert.
  const target = files.length ? "files" : state.source ? "project" : null;
  const [fileOv, setFileOv] = useState<EditingOverride | null>(() => fileOverride(files[0]));
  const onFilesChange = useCallback(
    (next: EditingOverride | null) => {
      for (const f of files) setFileOverride(f, next);
      setFileOv(next);
    },
    [files],
  );
  const override = target === "files" ? fileOv : target === "project" ? state.prefsOverride : null;
  const general = useGeneralScope();
  const video = useVideoScope(override, target === "files" ? onFilesChange : setPrefsOverride);
  // Déjà des réglages propres à cette vidéo : on les montre d'abord.
  const [kind, setKind] = useState<"general" | "video">(override ? "video" : "general");
  const scope = kind === "video" && target ? video : general;
  const [section, setSection] = useState<PrefsSection>("framing");

  useDismiss(!leaving, onClose, { modal: true });

  // Ouverture : focus dans la fenêtre. Fermeture : retour à l'élément qui avait le focus avant.
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    dialog.current?.focus({ preventScroll: true });
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  // Tab et Maj+Tab tournent dans la fenêtre.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const box = dialog.current;
      if (e.key !== "Tab" || !box) return;
      const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (!items.length) return;
      const first = items[0];
      const last = items[items.length - 1];
      const inside = box.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === first || !inside)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (document.activeElement === last || !inside)) {
        e.preventDefault();
        first.focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const p = t.prefs;
  const videoLabel = files.length > 1 ? p.theseVideos(files.length) : p.thisVideo;
  const videoName = files.length === 1 ? files[0].name : target === "project" ? state.source!.file.name : null;

  return (
    <div data-theme={theme} className={`fixed inset-0 z-50 grid place-items-center p-3 sm:p-4 ${leaving ? "pointer-events-none" : ""}`}>
      <button
        type="button"
        aria-label={t.common.close}
        tabIndex={-1}
        onClick={onClose}
        className={`absolute inset-0 bg-black/60 backdrop-blur-[2px] ${leaving ? "animate-fade-out" : "animate-fade-in"}`}
      />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className={`relative flex max-h-[min(88dvh,760px)] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-surface text-left text-fg shadow-[var(--shadow-pop)] outline-none ${
          leaving ? "animate-pop-out" : "animate-pop-in"
        }`}
      >
        <div className="border-b border-line px-5 pb-0 pt-5">
          <button type="button" aria-label={t.common.close} onClick={onClose} className={iconButton("sm", "absolute right-3 top-3")}>
            <IconClose className="h-3.5 w-3.5" />
          </button>
          <h2 id={titleId} className="flex items-center gap-2 pr-8 font-display text-lg font-bold tracking-tight">
            <IconSliders className="h-[18px] w-[18px] text-muted" />
            {p.title}
          </h2>
          <p className="mt-1 text-[13px] leading-relaxed text-muted">{p.intro}</p>

          {target && (
            <div className="mt-4 max-w-sm">
              <Segmented<"general" | "video">
                label={p.scope}
                options={[
                  { value: "general", label: p.general },
                  { value: "video", label: videoLabel },
                ]}
                value={kind}
                onChange={setKind}
              />
            </div>
          )}

          <div role="tablist" aria-label={p.title} className="-mb-px mt-4 flex gap-5">
            {SECTIONS.map((id) => {
              const selected = section === id;
              return (
                <button
                  key={id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  onClick={() => setSection(id)}
                  className={`border-b-2 pb-2.5 text-sm font-semibold transition-colors ${
                    selected ? "border-accent text-fg" : "border-transparent text-muted hover:text-fg"
                  }`}
                >
                  {p.sections[id]}
                </button>
              );
            })}
          </div>
        </div>

        <div role="tabpanel" aria-label={p.sections[section]} className="@container min-h-0 flex-1 overflow-y-auto px-5 pb-6 [&>section:first-child]:mt-5">
          <ScopeProvider scope={scope}>
            {section === "brand" ? <BrandSettings /> : <EditingSettings section={section} />}
          </ScopeProvider>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 border-t border-line px-5 py-3 text-[12px] leading-snug text-subtle">
          {scope.video ? (
            <>
              <span className="min-w-0 flex-1">{videoName ? p.videoNote(videoName) : p.videosNote}</span>
              {override && (
                <button type="button" onClick={() => (target === "files" ? onFilesChange(null) : setPrefsOverride(null))} className={button("ghost", "sm", "-my-1")}>
                  {p.resetAll}
                </button>
              )}
            </>
          ) : (
            <span>{status === "signed-in" ? p.savedAccount : p.savedBrowser}</span>
          )}
        </div>
      </div>
    </div>
  );
}

/** Bouton « Préférences » (accueil) et sa fenêtre. */
export default function PreferencesButton({ files = [], className = "" }: { files?: readonly File[]; className?: string }) {
  const [open, setOpen] = useState(false);
  const presence = usePresence(open);
  const { state } = useProject();
  // Réglages propres déjà choisis pour ces vidéos : petit point sur le bouton.
  const custom = files.length ? Boolean(fileOverride(files[0])) : Boolean(state.source && state.prefsOverride);
  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        title={t.prefs.buttonTitle}
        aria-haspopup="dialog"
        className={`relative inline-flex h-10 items-center gap-1.5 rounded-full border border-line-strong pl-3 pr-4 text-sm font-semibold text-fg transition-[background-color,border-color,transform] hover:border-fg/30 hover:bg-raised active:scale-95 ${className}`}
      >
        <IconSliders className="h-[18px] w-[18px]" />
        {t.prefs.button}
        {custom && <span aria-hidden="true" className="absolute right-1.5 top-1.5 h-2 w-2 rounded-full bg-accent ring-2 ring-surface" />}
      </button>
      {presence.mounted && <PreferencesDialog leaving={presence.leaving} onClose={() => setOpen(false)} files={files} />}
    </>
  );
}
