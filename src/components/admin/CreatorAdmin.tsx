"use client";

/**
 * Administration › Programme créateur : réglages, créateurs, commissions à vérifier, alertes,
 * versements, événements Stripe et journal d'audit.
 *
 * Chaque donnée vient de admin_programme et chaque action d'une fonction de la base qui vérifie
 * l'administrateur (program_admins) et écrit dans le journal d'audit. Le motif saisi en haut de
 * page accompagne chaque action dans ce journal. Un non-administrateur ne voit qu'un refus.
 */
import { useCallback, useEffect, useState, type ReactNode } from "react";
import Logo from "@/components/Logo";
import SidebarFrame, { MenuButton } from "@/components/layout/SidebarFrame";
import { button } from "@/components/ui/button";
import { IconAlert, IconSpinner } from "@/components/ui/icons";
import {
  adminApprovePayout,
  adminCancelPayout,
  adminOverview,
  adminReservedCode,
  adminResolveFlag,
  adminReviewCommission,
  adminSetCodeStatus,
  adminSuspendPayouts,
  adminUpdateSettings,
  ProgramError,
} from "@/lib/cloud-creator";
import { formatEuros } from "@/lib/creator-program";
import { t, uiLocale } from "@/i18n";
import { useAuth } from "@/state/auth";

type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any

const NUMBER_FIELDS = ["discount_bps", "discount_months", "commission_bps", "commission_months", "hold_days", "payout_min_cents"] as const;
const TOGGLES = ["program_open", "codes_need_approval", "payouts_need_review"] as const;

export default function CreatorAdmin() {
  const { status } = useAuth();
  const a = t.admin;
  const [data, setData] = useState<Row | null>(null);
  const [denied, setDenied] = useState(false);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState("");
  const [flash, setFlash] = useState<{ ok: boolean; text: string } | null>(null);
  const [form, setForm] = useState<Row>({});
  const [reserve, setReserve] = useState("");

  const load = useCallback(async () => {
    try {
      const d = await adminOverview();
      setData(d);
      setForm({ ...d.settings });
      setDenied(false);
    } catch (e) {
      if (e instanceof ProgramError && (e.code === "admin" || e.code === "auth")) setDenied(true);
      else setFlash({ ok: false, text: a.error(e instanceof Error ? e.message : String(e)) });
    }
  }, [a]);

  useEffect(() => {
    if (status === "signed-in") void load();
    else if (status === "signed-out") setDenied(true);
  }, [status, load]);

  /** Lance une action, affiche le résultat, recharge les chiffres. */
  const act = async (fn: () => Promise<unknown>, needsNote = false) => {
    if (needsNote && !note.trim()) return setFlash({ ok: false, text: a.noteRequired });
    setBusy(true);
    setFlash(null);
    try {
      await fn();
      setFlash({ ok: true, text: a.saved });
      await load();
    } catch (e) {
      setFlash({ ok: false, text: a.error(e instanceof ProgramError ? e.code : e instanceof Error ? e.message : String(e)) });
    }
    setBusy(false);
  };

  const date = (v: string) => (v ? new Date(v).toLocaleString(uiLocale(), { dateStyle: "short", timeStyle: "short" }) : "");
  const header = (
    <header className="flex h-14 items-center gap-2 px-3 sm:px-5 lg:hidden">
      <MenuButton />
      <Logo small />
    </header>
  );

  let body: ReactNode;
  if (denied) body = <p className="mt-8 text-body text-muted">{a.denied}</p>;
  else if (!data)
    body = (
      <p className="mt-8 flex items-center gap-2 text-body text-muted">
        <IconSpinner className="h-4 w-4" />
        {a.loading}
      </p>
    );
  else {
    const totals = data.totals ?? {};
    body = (
      <>
        <dl className="mt-6 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            [a.totals.creators, String(totals.creators ?? 0)],
            [a.totals.customers, String(totals.customers ?? 0)],
            [a.totals.revenue, formatEuros(totals.revenue_ht ?? 0)],
            [a.totals.pending, formatEuros(totals.pending ?? 0)],
            [a.totals.available, formatEuros(totals.available ?? 0)],
            [a.totals.paid, formatEuros(totals.paid ?? 0)],
          ].map(([k, v]) => (
            <div key={k} className="rounded-field border border-line bg-surface p-3">
              <dt className="text-caption text-muted">{k}</dt>
              <dd className="mt-0.5 font-display text-heading-sm font-semibold tabular-nums">{v}</dd>
            </div>
          ))}
        </dl>

        <div className="mt-6 flex flex-wrap items-end gap-3">
          <label className="flex min-w-64 flex-1 flex-col text-ui text-muted">
            {a.reason}
            <input value={note} onChange={(e) => setNote(e.target.value)} maxLength={300} className="mt-1 h-9 rounded-control border border-line-strong bg-canvas px-3 text-body text-fg focus:border-accent focus:outline-none" />
          </label>
          <button type="button" disabled={busy} onClick={() => void load()} className={button("secondary", "sm")}>
            {a.refresh}
          </button>
        </div>
        {flash && (
          <p role={flash.ok ? "status" : "alert"} className={`mt-3 flex items-center gap-1.5 text-body ${flash.ok ? "text-success" : "text-danger"}`}>
            {!flash.ok && <IconAlert className="h-4 w-4" />}
            {flash.text}
          </p>
        )}

        {/* Réglages */}
        <Block title={a.settings}>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {NUMBER_FIELDS.map((f) => (
              <label key={f} className="flex flex-col text-ui text-muted">
                {a.fields[f]}
                <input
                  type="number"
                  value={form[f] ?? ""}
                  onChange={(e) => setForm({ ...form, [f]: e.target.value === "" ? "" : Number(e.target.value) })}
                  className="mt-1 h-9 rounded-control border border-line-strong bg-canvas px-3 text-body tabular-nums text-fg focus:border-accent focus:outline-none"
                />
              </label>
            ))}
            <label className="flex flex-col text-ui text-muted">
              {a.fields.terms_version}
              <input value={form.terms_version ?? ""} onChange={(e) => setForm({ ...form, terms_version: e.target.value })} className="mt-1 h-9 rounded-control border border-line-strong bg-canvas px-3 text-body text-fg focus:border-accent focus:outline-none" />
            </label>
          </div>
          <div className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-ui">
            {TOGGLES.map((f) => (
              <label key={f} className="flex items-center gap-2">
                <input type="checkbox" checked={Boolean(form[f])} onChange={(e) => setForm({ ...form, [f]: e.target.checked })} className="accent-accent" />
                {a.toggles[f]}
              </label>
            ))}
            <span className="text-muted">{a.eligible} :</span>
            {["pro", "ultra"].map((p) => (
              <label key={p} className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={(form.eligible_plans ?? []).includes(p)}
                  onChange={(e) => {
                    const set = new Set<string>(form.eligible_plans ?? []);
                    if (e.target.checked) set.add(p);
                    else set.delete(p);
                    setForm({ ...form, eligible_plans: [...set] });
                  }}
                  className="accent-accent"
                />
                {t.offers.planName(p, p)}
              </label>
            ))}
          </div>
          <p className="mt-2 text-caption text-subtle">{a.termsWarning}</p>
          <button
            type="button"
            disabled={busy}
            onClick={() =>
              void act(() =>
                adminUpdateSettings(Object.fromEntries([...NUMBER_FIELDS, ...TOGGLES, "eligible_plans", "terms_version"].map((k) => [k, form[k]]))),
              )
            }
            className={button("primary", "sm", "mt-3")}
          >
            {a.save}
          </button>
        </Block>

        {/* À traiter */}
        <Block title={`${a.reviews} (${data.reviews.length})`}>
          <Table
            cols={[a.col.date, a.col.code, a.col.plan, a.col.base, a.col.amount, a.col.details, a.col.action]}
            rows={data.reviews.map((r: Row) => [
              date(r.created_at), r.code, `${r.plan ?? ""} ${r.billing_interval ?? ""}`, formatEuros(r.base_ht_cents), formatEuros(r.amount_cents), r.review_reason,
              <span key="a" className="flex gap-1">
                <button type="button" disabled={busy} onClick={() => void act(() => adminReviewCommission(r.id, true, note), true)} className={button("secondary", "sm")}>{a.act.approve}</button>
                <button type="button" disabled={busy} onClick={() => window.confirm(a.confirmReject) && void act(() => adminReviewCommission(r.id, false, note), true)} className={button("danger", "sm")}>{a.act.reject}</button>
              </span>,
            ])}
          />
        </Block>

        <Block title={`${a.flags} (${data.flags.length})`}>
          <Table
            cols={[a.col.date, a.col.code, a.col.type, a.col.severity, a.col.details, a.col.action]}
            rows={data.flags.map((f: Row) => [
              date(f.created_at), f.code, f.kind, f.severity, JSON.stringify(f.details),
              <span key="a" className="flex gap-1">
                <button type="button" disabled={busy} onClick={() => void act(() => adminResolveFlag(f.id, "dismissed", note), true)} className={button("secondary", "sm")}>{a.act.dismiss}</button>
                <button type="button" disabled={busy} onClick={() => void act(() => adminResolveFlag(f.id, "confirmed", note), true)} className={button("danger", "sm")}>{a.act.confirm}</button>
              </span>,
            ])}
          />
        </Block>

        <Block title={a.payouts}>
          <Table
            cols={[a.col.date, a.col.code, a.col.amount, a.col.status, a.col.details, a.col.action]}
            rows={data.payouts.map((p: Row) => [
              date(p.requested_at), p.code, formatEuros(p.amount_cents), t.creator.payoutStatus[p.status] ?? p.status,
              [p.stripe_transfer_id, p.failure_reason, p.note].filter(Boolean).join(" · "),
              p.status === "requested" ? (
                <span key="a" className="flex gap-1">
                  <button type="button" disabled={busy} onClick={() => void act(() => adminApprovePayout(p.id))} className={button("primary", "sm")}>{a.act.pay}</button>
                  <button type="button" disabled={busy} onClick={() => void act(() => adminCancelPayout(p.id, note), true)} className={button("ghost", "sm")}>{a.act.cancel}</button>
                </span>
              ) : p.status === "processing" ? (
                <button key="a" type="button" disabled={busy} onClick={() => void act(() => adminApprovePayout(p.id))} className={button("secondary", "sm")}>{a.act.retry}</button>
              ) : null,
            ])}
          />
        </Block>

        <Block title={a.creators}>
          <Table
            cols={[a.col.code, a.col.email, a.col.plan, a.col.status, a.col.customers, a.col.sales, a.col.earned, a.col.available, a.col.flags, a.col.payouts, a.col.action]}
            rows={data.creators.map((c: Row) => [
              c.code, c.email, c.plan, t.creator.status[c.code_status] ?? c.code_status, c.customers, c.sales, formatEuros(c.earned), formatEuros(c.available), c.open_flags,
              c.payouts_suspended ? `⏸ ${c.suspension_reason ?? ""}` : c.payouts_enabled ? "✓" : c.connected ? "…" : "—",
              <span key="a" className="flex flex-wrap gap-1">
                {c.code_id &&
                  (c.code_status === "disabled" ? (
                    <button type="button" disabled={busy} onClick={() => void act(() => adminSetCodeStatus(c.code_id, "active", note))} className={button("secondary", "sm")}>{a.act.enable}</button>
                  ) : (
                    <button type="button" disabled={busy} onClick={() => void act(() => adminSetCodeStatus(c.code_id, "disabled", note), true)} className={button("ghost", "sm")}>{c.code_status === "pending_review" ? a.act.reject : a.act.disable}</button>
                  ))}
                {c.code_id && c.code_status === "pending_review" && (
                  <button type="button" disabled={busy} onClick={() => void act(() => adminSetCodeStatus(c.code_id, "active", note))} className={button("secondary", "sm")}>{a.act.approve}</button>
                )}
                <button type="button" disabled={busy} onClick={() => void act(() => adminSuspendPayouts(c.id, !c.payouts_suspended, note), !c.payouts_suspended)} className={button(c.payouts_suspended ? "secondary" : "danger", "sm")}>
                  {c.payouts_suspended ? a.act.resume : a.act.suspend}
                </button>
              </span>,
            ])}
          />
        </Block>

        <Block title={a.commissions}>
          <Table
            cols={[a.col.date, a.col.code, a.col.kind, a.col.plan, a.col.base, a.col.amount, a.col.status]}
            rows={data.commissions.slice(0, 100).map((c: Row) => [
              date(c.created_at), c.code, c.kind, `${c.plan ?? ""} ${c.billing_interval ?? ""}`, formatEuros(c.base_ht_cents), formatEuros(c.amount_cents),
              `${t.creator.commissionStatus[c.review === "required" ? "review" : c.status] ?? c.status}${c.cancel_reason ? ` (${c.cancel_reason})` : ""}`,
            ])}
          />
        </Block>

        <Block title={a.reserved}>
          <div className="flex flex-wrap items-center gap-2">
            {data.reserved.map((code: string) => (
              <button key={code} type="button" disabled={busy} title={a.act.remove} onClick={() => void act(() => adminReservedCode(code, false))} className="rounded-full border border-line px-2.5 py-1 text-caption text-muted hover:border-danger hover:text-danger">
                {code} ×
              </button>
            ))}
            <input value={reserve} onChange={(e) => setReserve(e.target.value)} maxLength={16} className="h-8 w-40 rounded-control border border-line-strong bg-canvas px-2.5 text-body uppercase text-fg focus:border-accent focus:outline-none" />
            <button type="button" disabled={busy || !reserve.trim()} onClick={() => void act(async () => { await adminReservedCode(reserve, true); setReserve(""); })} className={button("secondary", "sm")}>
              {a.reservedAdd}
            </button>
          </div>
        </Block>

        <Block title={a.events}>
          <Table cols={[a.col.date, a.col.type, a.col.result]} rows={data.events.map((e: Row) => [date(e.received_at), `${e.type}${e.livemode ? " (live)" : ""}`, e.result])} />
        </Block>

        <Block title={a.audit}>
          <Table
            cols={[a.col.date, a.col.type, a.col.action, a.col.code, a.col.details]}
            rows={data.audit.map((l: Row) => [date(l.at), l.actor_kind, l.action, l.code ?? l.target, JSON.stringify(l.details)])}
          />
        </Block>
      </>
    );
  }

  return (
    <SidebarFrame header={header}>
      <main className="flex-1 animate-page-in px-4 pb-20 pt-6 sm:px-8 lg:pt-12">
        <div className="mx-auto w-full max-w-6xl">
          <p className="text-ui font-semibold text-accent">{a.title}</p>
          <h1 className="mt-1 font-display text-title font-bold tracking-tight">{a.program}</h1>
          {body}
        </div>
      </main>
    </SidebarFrame>
  );
}

function Block({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mt-10">
      <h2 className="mb-3 font-display text-heading-sm font-semibold tracking-tight">{title}</h2>
      {children}
    </section>
  );
}

function Table({ cols, rows }: { cols: string[]; rows: ReactNode[][] }) {
  if (rows.length === 0) return <p className="text-ui text-muted">{t.admin.none}</p>;
  return (
    <div className="max-h-[28rem] overflow-auto rounded-field border border-line">
      <table className="w-full border-collapse text-ui">
        <thead className="sticky top-0 bg-surface">
          <tr className="border-b border-line">
            {cols.map((c) => (
              <th key={c} scope="col" className="px-3 py-2 text-left font-medium text-subtle">
                {c}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {rows.map((r, i) => (
            <tr key={i} className="border-t border-line/70 align-top">
              {r.map((cell, j) => (
                <td key={j} className="max-w-72 break-words px-3 py-2 text-fg">
                  {cell}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
