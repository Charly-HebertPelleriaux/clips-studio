"use client";

/**
 * Fenêtre « Passer à Pro / Ultra » (page Offres) : récapitulatif, code créateur facultatif avec la
 * réduction affichée tout de suite, puis départ vers la page de paiement Stripe.
 *
 * Le prix réduit affiché vient de la base (apercu_code_createur) ; au paiement, le serveur refait
 * toutes les vérifications et prépare la commande lui-même (le navigateur n'envoie que le code).
 * Clavier : comme la fenêtre de connexion (Échap ferme, Tab reste dans la fenêtre, focus rendu).
 */
import { useEffect, useRef, useState, type FormEvent } from "react";
import { button, iconButton } from "@/components/ui/button";
import { IconAlert, IconCheck, IconClose, IconSpinner } from "@/components/ui/icons";
import { fetchConditions, previewCode, ProgramError, startCheckout, type CodePreview } from "@/lib/cloud-creator";
import { DEFAULT_CONDITIONS, formatEuros, formatPercent, normalizeCode } from "@/lib/creator-program";
import { t } from "@/i18n";
import { usePreferences } from "@/state/preferences";
import { useDismiss } from "@/state/useShortcuts";

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])';

const errorText = (e: unknown) => {
  const code = e instanceof ProgramError ? e.code : "generic";
  return t.checkout.errors[code] ?? t.checkout.errors.generic;
};

export default function CheckoutDialog({
  plan,
  planName,
  yearly,
  priceCents,
  initialCode,
  leaving = false,
  onClose,
}: {
  plan: "pro" | "ultra";
  planName: string;
  yearly: boolean;
  priceCents: number;
  initialCode: string;
  leaving?: boolean;
  onClose: () => void;
}) {
  const c = t.checkout;
  const [code, setCode] = useState(initialCode);
  const [preview, setPreview] = useState<CodePreview | null>(null);
  const [checking, setChecking] = useState(false);
  const [codeError, setCodeError] = useState<string | null>(null);
  const [paying, setPaying] = useState(false);
  const [payError, setPayError] = useState<string | null>(null);
  const [conditions, setConditions] = useState(DEFAULT_CONDITIONS);
  const dialog = useRef<HTMLDivElement>(null);
  const first = useRef<HTMLButtonElement>(null);
  const { theme } = usePreferences();
  const interval = yearly ? "year" : "month";

  useDismiss(!leaving && !paying, onClose, { modal: true });

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    first.current?.focus();
    return () => {
      if (before?.isConnected) before.focus({ preventScroll: true });
    };
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const box = dialog.current;
      if (e.key !== "Tab" || !box) return;
      const items = Array.from(box.querySelectorAll<HTMLElement>(FOCUSABLE)).filter((el) => el.offsetParent !== null);
      if (items.length === 0) return;
      const inside = box.contains(document.activeElement);
      if (e.shiftKey && (document.activeElement === items[0] || !inside)) {
        e.preventDefault();
        items[items.length - 1].focus();
      } else if (!e.shiftKey && (document.activeElement === items[items.length - 1] || !inside)) {
        e.preventDefault();
        items[0].focus();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const apply = async (e?: FormEvent) => {
    e?.preventDefault();
    const value = normalizeCode(code);
    if (!value || checking) return;
    setChecking(true);
    setCodeError(null);
    try {
      setPreview(await previewCode(value, plan, interval));
      setCode(value);
    } catch (err) {
      setPreview(null);
      setCodeError(errorText(err));
    } finally {
      setChecking(false);
    }
  };

  // Code reçu par un lien de créateur : vérifié dès l'ouverture. Conditions réelles pour l'accroche.
  useEffect(() => {
    if (initialCode) void apply();
    fetchConditions().then(setConditions, () => {});
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const pay = async () => {
    setPaying(true);
    setPayError(null);
    try {
      // Seul le code déjà vérifié part avec la commande ; le serveur le vérifie de nouveau.
      await startCheckout(plan, interval, preview?.code ?? "");
    } catch (err) {
      setPaying(false);
      setPayError(errorText(err));
    }
  };

  const due = preview ? preview.discountedCents : priceCents;
  const teaser = conditions.open && conditions.discountBps > 0 && conditions.eligiblePlans.includes(plan);
  const pct = formatPercent(conditions.discountBps);
  // Arrondi vers le bas : l'accroche ne promet jamais plus que ce que Stripe accordera.
  const periods = yearly ? Math.ceil(conditions.discountMonths / 12) : conditions.discountMonths;
  const saved = Math.floor((priceCents * conditions.discountBps) / 10000) * periods;

  return (
    <div data-theme={theme} className={`fixed inset-0 z-50 grid place-items-center p-4 ${leaving ? "pointer-events-none" : ""}`}>
      <button
        type="button"
        aria-label={t.common.close}
        tabIndex={-1}
        onClick={() => !paying && onClose()}
        className={`absolute inset-0 bg-black/60-[2px] ${leaving ? "animate-fade-out" : "animate-fade-in"}`}
      />
      <div
        ref={dialog}
        role="dialog"
        aria-modal="true"
        aria-labelledby="checkout-title"
        tabIndex={-1}
        className={`relative w-full max-w-sm rounded-panel border border-line bg-surface p-5 text-fg shadow-pop outline-none ${leaving ? "animate-pop-out" : "animate-pop-in"}`}
      >
        <button ref={first} type="button" aria-label={t.common.close} onClick={onClose} disabled={paying} className={iconButton("sm", "absolute right-3 top-3")}>
          <IconClose className="h-3.5 w-3.5" />
        </button>
        <h2 id="checkout-title" className="pr-8 font-display text-heading-sm font-semibold tracking-tight">
          {c.title(planName)}
        </h2>
        <p className="mt-1 text-ui text-muted">{c.period(yearly)}</p>

        <div className="mt-4 rounded-field border border-line bg-raised/40 p-3.5">
          <p className="text-ui text-muted">{c.today}</p>
          <p className="mt-0.5 flex flex-wrap items-baseline gap-x-2">
            <span className="font-display text-heading font-semibold tabular-nums tracking-tight">{formatEuros(due)}</span>
            <span className="text-body text-muted">{c.perPeriod(yearly)}</span>
            {preview && <span className="text-ui text-subtle line-through">{c.insteadOf(formatEuros(preview.priceCents))}</span>}
          </p>
          {preview && (
            <p className="mt-1.5 flex items-center gap-1.5 text-ui font-medium text-success">
              <IconCheck className="h-3.5 w-3.5" />
              {c.applied(formatPercent(preview.discountBps), preview.discountMonths)}
            </p>
          )}
        </div>

        <form onSubmit={apply} className="mt-4">
          <label htmlFor="checkout-code" className="text-caption font-medium text-muted">
            {c.codeLabel}
          </label>
          <div className="mt-1.5 flex gap-2">
            <input
              id="checkout-code"
              type="text"
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="characters"
              maxLength={24}
              value={code}
              disabled={Boolean(preview) || paying}
              onChange={(e) => {
                setCode(e.target.value);
                setCodeError(null);
              }}
              placeholder={c.codePlaceholder}
              className="h-10 min-w-0 flex-1 rounded-field border border-line-strong bg-canvas px-3 text-body uppercase tracking-wide text-fg placeholder:normal-case placeholder:tracking-normal placeholder:text-subtle focus:border-accent focus:outline-none disabled:opacity-70"
            />
            {preview ? (
              <button
                type="button"
                disabled={paying}
                onClick={() => {
                  setPreview(null);
                  setCode("");
                }}
                className={button("ghost", "md")}
              >
                {c.remove}
              </button>
            ) : (
              <button type="submit" disabled={checking || !normalizeCode(code)} className={button("secondary", "md")}>
                {checking && <IconSpinner className="h-4 w-4" />}
                {c.apply}
              </button>
            )}
          </div>
          {codeError ? (
            <p role="alert" className="mt-2 flex items-start gap-1.5 text-caption text-danger">
              <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
              {codeError}
            </p>
          ) : (
            teaser &&
            !preview &&
            saved > 0 && <p className="mt-2 text-caption font-medium text-accent">{c.codeHint(pct, conditions.discountMonths, formatEuros(saved))}</p>
          )}
        </form>

        {payError && (
          <p role="alert" className="mt-3 flex items-start gap-1.5 text-caption text-danger">
            <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
            {payError}
          </p>
        )}
        <button type="button" onClick={() => void pay()} disabled={paying || checking} className={button("primary", "lg", "mt-4 w-full")}>
          {paying && <IconSpinner className="h-4 w-4" />}
          {paying ? c.redirecting : c.pay}
        </button>
        <p className="mt-3 text-caption leading-relaxed text-subtle">
          {c.secure} {c.cancelAnytime}
        </p>
      </div>
    </div>
  );
}
