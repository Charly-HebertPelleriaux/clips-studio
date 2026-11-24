"use client";

/**
 * Programme créateur (Paramètres › Programme créateur, #createur) : abonnés Ultra seulement.
 *
 * Sans code : fonctionnement, conditions, choix du code (disponibilité vérifiée par la base).
 * Avec un code : le code à partager, la réduction et la commission, trois chiffres (disponible,
 * en attente, cumulé), les versements (Stripe Connect) et l'historique.
 *
 * Tous les chiffres viennent de mon_programme_createur, qui ne renvoie que ceux du compte connecté
 * et aucune donnée sur les clients apportés (ni nom, ni adresse : seulement l'offre et le montant).
 */
import Link from "next/link";
import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconLink, IconSpinner } from "@/components/ui/icons";
import { copyText } from "@/lib/clipboard";
import {
  checkCode,
  connectPayouts,
  createCode,
  fetchDashboard,
  openPayoutDashboard,
  ProgramError,
  refreshPayoutAccount,
  requestPayout,
} from "@/lib/cloud-creator";
import {
  codeShapeOk,
  formatEuros,
  formatPercent,
  normalizeCode,
  shareLink,
  type CreatorState,
  type ProgramConditions,
  type ProgramDashboard,
} from "@/lib/creator-program";
import { t, uiLocale } from "@/i18n";

const TERMS_HREF = "/programme-createur/conditions";

export default function CreatorProgram() {
  const [data, setData] = useState<ProgramDashboard | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [returning, setReturning] = useState(false);

  const load = useCallback(async () => {
    setError(null);
    try {
      setData(await fetchDashboard());
    } catch (e) {
      setError(e instanceof ProgramError && e.code === "not-ready" ? t.creator.unavailable : t.creator.loadError);
    }
  }, []);

  // Retour de l'inscription Stripe (?versements=retour) : état du compte relu chez Stripe.
  // Lien expiré (?versements=relancer) : un nouveau lien est demandé, comme Stripe le prévoit.
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const back = params.get("versements");
    if (back) history.replaceState(history.state, "", window.location.pathname + window.location.hash);
    if (back === "relancer") {
      void connectPayouts().catch(() => load());
      return;
    }
    if (back === "retour") {
      setReturning(true);
      void refreshPayoutAccount()
        .catch(() => null)
        .finally(() => {
          setReturning(false);
          void load();
        });
      return;
    }
    void load();
  }, [load]);

  if (returning || (!data && !error)) {
    return (
      <p className="flex items-center gap-2 py-6 text-sm text-muted">
        <IconSpinner className="h-4 w-4" />
        {returning ? t.creator.returning : t.common.loading}
      </p>
    );
  }
  if (error || !data) {
    return (
      <div className="py-6">
        <p role="alert" className="flex items-center gap-2 text-sm text-danger">
          <IconAlert className="h-4 w-4" />
          {error}
        </p>
        <button type="button" onClick={() => void load()} className={button("secondary", "sm", "mt-3")}>
          {t.creator.retry}
        </button>
      </div>
    );
  }

  if (!data.creator) {
    return (
      <div className="py-5">
        <p className="max-w-xl text-[14px] leading-relaxed text-muted">{t.creator.intro}</p>
        <HowItWorks conditions={data.conditions} />
        {data.eligible ? (
          <CreateCode conditions={data.conditions} onCreated={load} />
        ) : (
          <div className="mt-6 rounded-2xl border border-dashed border-line-strong p-5">
            <p className="text-sm font-medium text-fg">{t.creator.ultraOnly}</p>
            <Link href="/offres" className={button("primary", "sm", "mt-3")}>
              {t.common.seeOffers}
            </Link>
          </div>
        )}
      </div>
    );
  }

  return <Dashboard creator={data.creator} conditions={data.conditions} onChange={load} />;
}

// ---------- Sans code ----------

function HowItWorks({ conditions: c }: { conditions: ProgramConditions }) {
  const steps = t.creator.steps({
    discount: formatPercent(c.discountBps),
    months: c.discountMonths,
    commission: formatPercent(c.commissionBps),
    cMonths: c.commissionMonths,
    hold: c.holdDays,
    min: formatEuros(c.payoutMinCents),
  });
  return (
    <div className="mt-6">
      <h3 className="text-[13px] font-semibold text-subtle">{t.creator.how}</h3>
      <ol className="mt-3 space-y-3">
        {steps.map((s, i) => (
          <li key={s} className="flex gap-3 text-[14px] leading-relaxed">
            <span className="grid h-6 w-6 shrink-0 place-items-center rounded-full bg-raised text-xs font-semibold text-fg tabular-nums">{i + 1}</span>
            <span className="text-muted">{s}</span>
          </li>
        ))}
      </ol>
      <p className="mt-4 text-[12.5px] leading-relaxed text-subtle">
        {t.creator.notGuaranteed}{" "}
        <Link href={TERMS_HREF} className="underline underline-offset-2 hover:text-fg">
          {t.creator.readTerms}
        </Link>
      </p>
    </div>
  );
}

function CreateCode({ conditions, onCreated }: { conditions: ProgramConditions; onCreated: () => Promise<void> }) {
  const c = t.creator;
  const [raw, setRaw] = useState("");
  const [state, setState] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [accepted, setAccepted] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const code = normalizeCode(raw);
  const asked = useRef("");

  // Disponibilité vérifiée par la base, une fois la saisie arrêtée (pas à chaque touche).
  useEffect(() => {
    setFailure(null);
    asked.current = code;
    if (!code || !codeShapeOk(code)) {
      setChecking(false);
      setState(code ? "invalide" : null);
      return;
    }
    setChecking(true);
    const timer = setTimeout(async () => {
      try {
        const s = await checkCode(code);
        if (asked.current === code) setState(s);
      } catch {
        if (asked.current === code) setState(null);
      } finally {
        if (asked.current === code) setChecking(false);
      }
    }, 450);
    return () => clearTimeout(timer);
  }, [code]);

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (busy || state !== "libre" || !accepted) return;
    setBusy(true);
    setFailure(null);
    try {
      await createCode(code, conditions.termsVersion);
      await onCreated();
    } catch (err) {
      const k = err instanceof ProgramError ? err.code : "generic";
      setFailure(c.createErrors[k] ?? c.availability[k] ?? c.createErrors.generic);
      setBusy(false);
    }
  };

  const tone = state === "libre" ? "text-success" : "text-danger";
  return (
    <form onSubmit={submit} className="mt-7 rounded-2xl border border-line bg-surface p-5">
      <h3 className="font-display text-base font-bold tracking-tight">{c.createTitle}</h3>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">{c.createHint}</p>
      <label htmlFor="creator-code" className="mt-4 block text-xs font-medium text-muted">
        {c.codeLabel}
      </label>
      <input
        id="creator-code"
        type="text"
        autoComplete="off"
        spellCheck={false}
        autoCapitalize="characters"
        maxLength={24}
        value={raw}
        onChange={(e) => setRaw(e.target.value)}
        aria-describedby="creator-code-state"
        className="mt-1.5 h-11 w-full max-w-xs rounded-xl border border-line-strong bg-canvas px-3.5 font-display text-base font-bold uppercase tracking-wider text-fg focus:border-accent focus:outline-none"
      />
      <p id="creator-code-state" aria-live="polite" className="mt-2 min-h-5 text-xs">
        {code && code !== raw.trim().toUpperCase() && <span className="mr-2 text-subtle">{code}</span>}
        {checking ? (
          <span className="text-subtle">{c.checking}</span>
        ) : (
          state && <span className={tone}>{c.availability[state] ?? state}</span>
        )}
      </p>
      <label className="mt-3 flex items-start gap-2.5 text-[13px] leading-relaxed text-muted">
        <input type="checkbox" checked={accepted} onChange={(e) => setAccepted(e.target.checked)} className="mt-1 h-4 w-4 shrink-0 accent-accent" />
        <span>
          {c.accept}{" "}
          <Link href={TERMS_HREF} target="_blank" className="font-medium text-fg underline underline-offset-2">
            {c.termsLink}
          </Link>
          .
        </span>
      </label>
      {failure && (
        <p role="alert" className="mt-3 flex items-start gap-1.5 text-xs text-danger">
          <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
          {failure}
        </p>
      )}
      <button type="submit" disabled={busy || checking || state !== "libre" || !accepted} className={button("primary", "md", "mt-4")}>
        {busy && <IconSpinner className="h-4 w-4" />}
        {c.create}
      </button>
    </form>
  );
}

// ---------- Avec un code ----------

function Dashboard({ creator: k, conditions, onChange }: { creator: CreatorState; conditions: ProgramConditions; onChange: () => Promise<void> }) {
  const c = t.creator;
  const [copied, setCopied] = useState<"code" | "link" | null>(null);
  const [busy, setBusy] = useState<"connect" | "details" | "payout" | null>(null);
  const [message, setMessage] = useState<{ tone: "success" | "danger"; text: string } | null>(null);

  const copy = async (what: "code" | "link") => {
    if (await copyText(what === "code" ? k.code : shareLink(window.location.origin, k.code))) {
      setCopied(what);
      setTimeout(() => setCopied(null), 2000);
    }
  };

  const run = async (kind: "connect" | "details" | "payout") => {
    setBusy(kind);
    setMessage(null);
    try {
      if (kind === "connect") return await connectPayouts();
      if (kind === "details") await openPayoutDashboard();
      else {
        const status = await requestPayout();
        setMessage({ tone: "success", text: status === "paid" ? c.paid : c.requested });
        await onChange();
      }
    } catch (e) {
      const code = e instanceof ProgramError ? e.code : "generic";
      setMessage({ tone: "danger", text: c.payoutErrors[code] ?? c.blockers[code] ?? c.payoutErrors.generic });
      if (kind === "payout") await onChange();
    }
    setBusy(null);
  };

  const date = (ms: number) => new Date(ms).toLocaleDateString(uiLocale(), { day: "numeric", month: "short", year: "numeric" });
  const plan = (p: string | null) => t.offers.planName(p ?? "", p ?? "");

  return (
    <div className="py-5">
      {/* Le code */}
      <section className="rounded-2xl border border-line bg-surface p-5">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <p className="text-[13px] text-muted">{c.yourCode}</p>
          <span
            className={`rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
              k.codeStatus === "active" ? "bg-success/12 text-success" : "bg-warning/15 text-warning"
            }`}
          >
            {c.status[k.codeStatus] ?? k.codeStatus}
          </span>
        </div>
        <p className="mt-1 select-all break-all font-display text-3xl font-extrabold tracking-wider">{k.code}</p>
        <p className="mt-1 text-[13px] text-muted">
          {c.terms(formatPercent(conditions.discountBps), formatPercent(conditions.commissionBps), conditions.commissionMonths)}
        </p>
        {c.statusHint[k.codeStatus] && <p className="mt-2 max-w-xl text-[12.5px] leading-relaxed text-warning">{c.statusHint[k.codeStatus]}</p>}
        <div className="mt-4 flex flex-wrap gap-2">
          <button type="button" onClick={() => void copy("code")} className={button("secondary", "sm")}>
            {copied === "code" ? <IconCheck className="h-3.5 w-3.5 text-success" /> : null}
            {copied === "code" ? c.copied : c.copy}
          </button>
          <button type="button" onClick={() => void copy("link")} className={button("ghost", "sm")}>
            {copied === "link" ? <IconCheck className="h-3.5 w-3.5 text-success" /> : <IconLink className="h-3.5 w-3.5" />}
            {copied === "link" ? c.copied : c.copyLink}
          </button>
        </div>
        <p className="mt-2 text-[12px] text-subtle">{c.shareHint}</p>
      </section>

      {/* Les chiffres */}
      <dl className="mt-4 grid gap-3 @lg:grid-cols-3">
        <Stat label={c.available} value={formatEuros(k.totals.available)} strong />
        <Stat label={c.pending} value={formatEuros(k.totals.pending + (k.account.payoutsEnabled ? 0 : k.totals.validated))} hint={c.pendingHint(conditions.holdDays)} />
        <Stat label={c.earned} value={formatEuros(k.totals.earned)} hint={`${c.customers(k.customers)} · ${c.sales(k.sales)}`} />
      </dl>
      {k.totals.validated > 0 && !k.account.payoutsEnabled && (
        <p className="mt-2 text-[12.5px] text-subtle">{c.validatedWaiting(formatEuros(k.totals.validated))}</p>
      )}

      {/* Versements */}
      <section className="mt-8">
        <h3 className="text-[13px] font-semibold text-subtle">{c.payouts}</h3>
        <div className="mt-2 flex flex-col gap-3 border-t border-line pt-4 @lg:flex-row @lg:items-center @lg:justify-between @lg:gap-8">
          <div className="min-w-0">
            <p className="text-sm font-medium text-fg">
              {!k.account.connected ? c.setup : k.account.payoutsEnabled ? c.ready : c.verifying}
            </p>
            <p className="mt-1 max-w-xl text-[13px] leading-relaxed text-muted">
              {!k.account.connected
                ? c.setupHint
                : k.account.payoutsEnabled
                  ? k.payoutBlocker && k.payoutBlocker !== "seuil"
                    ? c.blockers[k.payoutBlocker]
                    : c.readyHint(formatEuros(conditions.payoutMinCents))
                  : c.verifyingHint}
            </p>
            {k.totals.paid > 0 && <p className="mt-1 text-[12.5px] text-subtle">{c.paidTotal(formatEuros(k.totals.paid))}</p>}
          </div>
          <div className="flex shrink-0 flex-wrap gap-2">
            {!k.account.connected || !k.account.payoutsEnabled ? (
              <button type="button" disabled={busy !== null} onClick={() => void run("connect")} className={button("primary", "sm")}>
                {busy === "connect" && <IconSpinner className="h-3.5 w-3.5" />}
                {k.account.connected ? c.finish : c.setup}
              </button>
            ) : (
              <>
                <button type="button" disabled={busy !== null || !k.canRequestPayout} onClick={() => void run("payout")} className={button("primary", "sm")}>
                  {busy === "payout" && <IconSpinner className="h-3.5 w-3.5" />}
                  {c.request}
                </button>
                <button type="button" disabled={busy !== null} onClick={() => void run("details")} className={button("secondary", "sm")}>
                  {busy === "details" && <IconSpinner className="h-3.5 w-3.5" />}
                  {c.details}
                </button>
              </>
            )}
          </div>
        </div>
        {message && (
          <p role={message.tone === "danger" ? "alert" : "status"} className={`mt-3 text-[13px] ${message.tone === "danger" ? "text-danger" : "text-success"}`}>
            {message.text}
          </p>
        )}
      </section>

      {/* Historique */}
      <History title={c.commissions} empty={c.noCommissions}>
        {k.commissions.map((x, i) => (
          <HistoryRow
            key={i}
            date={date(x.createdAt)}
            label={x.kind === "sale" ? c.sale(plan(x.plan), x.interval === "year") : (c.kinds[x.kind] ?? x.kind)}
            amount={formatEuros(x.amountCents)}
            status={c.commissionStatus[x.status] ?? x.status}
            muted={x.status === "cancelled"}
          />
        ))}
      </History>
      <History title={c.payoutHistory} empty={c.noPayouts}>
        {k.payouts.map((x, i) => (
          <HistoryRow
            key={i}
            date={date(x.requestedAt)}
            label={c.payouts}
            amount={formatEuros(x.amountCents)}
            status={c.payoutStatus[x.status] ?? x.status}
            muted={x.status === "cancelled" || x.status === "failed"}
          />
        ))}
      </History>

      <details className="group mt-8 rounded-2xl border border-line px-5 py-4">
        <summary className="cursor-pointer list-none text-sm font-medium text-fg marker:hidden">{c.how}</summary>
        <HowItWorks conditions={conditions} />
      </details>
    </div>
  );
}

function Stat({ label, value, hint, strong = false }: { label: string; value: string; hint?: string; strong?: boolean }) {
  return (
    <div className={`rounded-2xl border p-4 ${strong ? "border-accent/50 bg-surface" : "border-line bg-surface"}`}>
      <dt className="text-[13px] text-muted">{label}</dt>
      <dd className="mt-1 font-display text-2xl font-extrabold tabular-nums tracking-tight">{value}</dd>
      {hint && <dd className="mt-1 text-[12px] leading-snug text-subtle">{hint}</dd>}
    </div>
  );
}

function History({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <section className="mt-8">
      <h3 className="text-[13px] font-semibold text-subtle">{title}</h3>
      {children.length === 0 ? (
        <p className="mt-2 border-t border-line pt-4 text-[13px] text-muted">{empty}</p>
      ) : (
        <ul className="mt-2 max-h-80 divide-y divide-line overflow-y-auto border-t border-line">{children}</ul>
      )}
    </section>
  );
}

function HistoryRow({ date, label, amount, status, muted }: { date: string; label: string; amount: string; status: string; muted: boolean }) {
  return (
    <li className={`flex items-center gap-3 py-2.5 text-[13px] ${muted ? "opacity-60" : ""}`}>
      <span className="w-24 shrink-0 tabular-nums text-subtle">{date}</span>
      <span className="min-w-0 flex-1 truncate text-fg">{label}</span>
      <span className="shrink-0 text-subtle">{status}</span>
      <span className="w-20 shrink-0 text-right font-medium tabular-nums text-fg">{amount}</span>
    </li>
  );
}
