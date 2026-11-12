"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { button, iconButton } from "@/components/ui/button";
import { IconAlert, IconCheck, IconClose, IconSpinner } from "@/components/ui/icons";
import { t } from "@/i18n";
import { usePreferences } from "@/state/preferences";

/**
 * Fenêtre de connexion : l'utilisateur donne son adresse e-mail et reçoit un lien.
 * Pas de mot de passe ; le même lien sert à créer le compte la première fois.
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
  const { theme } = usePreferences();

  useEffect(() => {
    input.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (state.kind === "sending") return;
    setState({ kind: "sending" });
    const error = await onSend(email);
    setState(error ? { kind: "error", message: error } : { kind: "sent" });
  };

  return (
    <div data-theme={theme} className={`fixed inset-0 z-50 grid place-items-center p-4 ${leaving ? "pointer-events-none" : ""}`}>
      <button
        type="button"
        aria-label={t.common.close}
        onClick={onClose}
        className={`absolute inset-0 bg-black/60 backdrop-blur-[2px] ${leaving ? "animate-fade-out" : "animate-fade-in"}`}
      />
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="login-title"
        className={`relative w-full max-w-sm rounded-2xl border border-line bg-surface p-5 text-fg shadow-[var(--shadow-pop)] ${leaving ? "animate-pop-out" : "animate-pop-in"}`}
      >
        <button type="button" aria-label={t.common.close} onClick={onClose} className={iconButton("sm", "absolute right-3 top-3")}>
          <IconClose className="h-3.5 w-3.5" />
        </button>
        <h2 id="login-title" className="pr-8 font-display text-lg font-bold tracking-tight">
          {t.login.title}
        </h2>
        <p className="mt-1 text-[13px] leading-relaxed text-muted">
          {reason ?? t.login.defaultReason}
        </p>

        {state.kind === "sent" ? (
          <div aria-live="polite" className="mt-4 rounded-xl border border-line bg-raised/60 p-3.5 animate-fade-in">
            <p className="flex items-center gap-2 text-sm font-semibold text-fg">
              <IconCheck className="h-4 w-4 text-success" />
              {t.login.sent(email.trim())}
            </p>
            <p className="mt-1.5 text-xs leading-relaxed text-muted">
              {t.login.sentHint}
            </p>
            <button type="button" onClick={() => setState({ kind: "idle" })} className={button("ghost", "sm", "mt-2 -ml-3")}>
              {t.login.changeEmail}
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-4">
            <label htmlFor="login-email" className="text-xs font-medium text-muted">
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
              className="mt-1.5 h-11 w-full rounded-xl border border-line-strong bg-canvas px-3.5 text-sm text-fg placeholder:text-subtle focus:border-accent focus:outline-none"
            />
            {state.kind === "error" && (
              <p role="alert" className="mt-2 flex items-start gap-1.5 text-xs text-danger">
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
