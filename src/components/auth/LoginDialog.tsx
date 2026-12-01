"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { button, iconButton } from "@/components/ui/button";
import { IconAlert, IconCheck, IconClose, IconSpinner } from "@/components/ui/icons";
import { t } from "@/i18n";
import { usePreferences } from "@/state/preferences";
import { useDismiss } from "@/state/useShortcuts";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), textarea:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

/**
 * Fenêtre de connexion : l'utilisateur donne son adresse e-mail et reçoit un lien.
 * Pas de mot de passe ; le même lien sert à créer le compte la première fois.
 *
 * Clavier (audit du 15 novembre 2026) : Échap ferme la fenêtre, et seulement elle (pas le menu
 * ouvert derrière) ; Tab reste dans la fenêtre ; à la fermeture, le focus revient là où il était
 * (le bouton qui l'a ouverte). Les raccourcis de la page sont suspendus tant qu'elle est ouverte.
 */
export default function LoginDialog({
  reason,
  leaving = false,
  onSend,
  onClose,
}: {
  reason?: string;
  /** Fermeture en cours (animation de sortie). */
  leaving?: boolean;
  onSend: (email: string) => Promise<string | null>;
  onClose: () => void;
}) {
  const [email, setEmail] = useState("");
  const [state, setState] = useState<{ kind: "idle" | "sending" | "sent" } | { kind: "error"; message: string }>({
    kind: "idle",
  });
  const input = useRef<HTMLInputElement>(null);
  const dialog = useRef<HTMLDivElement>(null);
  const { theme } = usePreferences();

  // Échap : ferme cette fenêtre (couche du dessus) ; fenêtre modale : rien d'autre au clavier.
  useDismiss(!leaving, onClose, { modal: true });

  // Ouverture : focus dans le champ. Fermeture : retour à l'élément qui avait le focus avant.
  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    input.current?.focus();
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  // Lien envoyé : le champ disparaît, le focus reste dans la fenêtre (pas sur la page derrière).
  useEffect(() => {
    if (state.kind === "sent") dialog.current?.focus({ preventScroll: true });
  }, [state.kind]);

  // Tab et Maj+Tab tournent dans la fenêtre.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const box = dialog.current;
      if (e.key !== "Tab" || !box) return;
      const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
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

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (state.kind === "sending") return;
    setState({ kind: "sending" });
    const error = await onSend(email);
    setState(error ? { kind: "error", message: error } : { kind: "sent" });
  };

  return (
    <div data-theme={theme} className={`fixed inset-0 z-50 grid place-items-center p-4 ${leaving ? "pointer-events-none" : ""}`}>
      {/* Fond : un clic ferme la fenêtre (hors du parcours au clavier : Échap fait la même chose). */}
      <button
        type="button"
        aria-label={t.common.close}
        tabIndex={-1}
        onClick={onClose}
        className={`absolute inset-0 bg-black/60-[2px] ${leaving ? "animate-fade-out" : "animate-fade-in"}`}
      />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-title"
        tabIndex={-1}
        className={`relative outline-none w-full max-w-sm rounded-panel border border-line bg-surface p-5 text-fg shadow-pop ${leaving ? "animate-pop-out" : "animate-pop-in"}`}
      >
        <button type="button" aria-label={t.common.close} onClick={onClose} className={iconButton("sm", "absolute right-3 top-3")}>
          <IconClose className="h-3.5 w-3.5" />
        </button>
        <h2 id="login-title" className="pr-8 font-display text-heading-sm font-semibold tracking-tight">
          {t.login.title}
        </h2>
        <p className="mt-1 text-ui leading-relaxed text-muted">
          {reason ?? t.login.defaultReason}
        </p>

        {state.kind === "sent" ? (
          <div aria-live="polite" className="mt-4 rounded-field border border-line bg-raised/60 p-3.5 animate-fade-in">
            <p className="flex items-center gap-2 text-body font-semibold text-fg">
              <IconCheck className="h-4 w-4 text-success" />
              {t.login.sent(email.trim())}
            </p>
            <p className="mt-1.5 text-caption leading-relaxed text-muted">
              {t.login.sentHint}
            </p>
            <button type="button" onClick={() => setState({ kind: "idle" })} className={button("ghost", "sm", "mt-2 -ml-3")}>
              {t.login.changeEmail}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4">
            <label htmlFor="login-email" className="text-caption font-medium text-muted">
              {t.login.email}
            </label>
            <input
              ref={input}
              id="login-email"
              type="email"
              autoComplete="email"
              inputMode="email"
              required
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (state.kind === "error") setState({ kind: "idle" });
              }}
              placeholder={t.login.emailPlaceholder}
              className="mt-1.5 h-11 w-full rounded-field border border-line-strong bg-canvas px-3.5 text-body text-fg placeholder:text-subtle focus:border-accent focus:outline-none"
            />
            {state.kind === "error" && (
              <p role="alert" className="mt-2 flex items-start gap-1.5 text-caption text-danger">
                <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
                {state.message}
              </p>
            )}
            <button
              type="submit"
              disabled={state.kind === "sending" || !email.trim()}
              className={button("primary", "md", "mt-3 w-full justify-center")}
            >
              {state.kind === "sending" && <IconSpinner className="h-4 w-4" />}
              {t.login.send}
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
