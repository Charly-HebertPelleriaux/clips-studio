"use client";

/**
 * Fenêtre « Résultats après publication » : l'utilisateur recopie les chiffres d'un clip publié
 * (une plateforme à la fois). Seules les vues et les dates sont obligatoires ; le reste se remplit
 * selon ce que la plateforme affiche. Les chiffres inhabituels sont signalés, jamais bloqués.
 * Contrôles : lib/performance.ts (checkForm).
 */
import { useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import { button, fieldLabel, iconButton } from "@/components/ui/button";
import { IconAlert, IconChevronDown, IconClose, IconSpinner } from "@/components/ui/icons";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import {
  ADVISED_AGE_DAYS,
  checkForm,
  formFrom,
  PLATFORMS,
  type ClipSnapshot,
  type FormField,
  type PerformanceEntry,
  type PerformanceForm as FormValues,
  type Platform,
} from "@/lib/performance";
import { usePreferences } from "@/state/preferences";
import { useDismiss } from "@/state/useShortcuts";

/** Chiffres facultatifs, repliés par défaut. */
const OPTIONAL: FormField[] = ["likes", "comments", "shares", "avgWatch", "retention", "completion"];

const FOCUSABLE ='a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), [tabindex]:not([tabindex="-1"])';

export interface FormTarget {
  projectId: string;
  clipId: string;
  /** Photo du clip (la note gardée est celle du premier relevé : elle ne change plus ensuite). */
  snapshot: ClipSnapshot;
  /** Relevés déjà enregistrés pour ce clip, par plateforme. */
  existing: Partial<Record<Platform, PerformanceEntry>>;
}

export default function PerformanceForm({
  target,
  platform: initialPlatform,
  leaving = false,
  onSave,
  onDelete,
  onClose,
}: {
  target: FormTarget;
  platform: Platform;
  leaving?: boolean;
  onSave: (entry: PerformanceEntry) => Promise<void>;
  onDelete: (entry: PerformanceEntry) => Promise<void>;
  onClose: () => void;
}) {
  const tp = t.performance;
  const { theme } = usePreferences();
  const [form, setForm] = useState<FormValues>(() =>
    formFrom(target.existing[initialPlatform] ?? null, initialPlatform, new Date()),
  );
  const [touched, setTouched] = useState(false);
  const [saving, setSaving] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  /** Chiffres facultatifs dépliés par l'utilisateur. */
  const [moreOpen, setMoreOpen] = useState(false);
  const dialog = useRef<HTMLDivElement>(null);
  const firstField = useRef<HTMLInputElement>(null);

  useDismiss(!leaving, onClose, { modal: true });

  useEffect(() => {
    const before = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    firstField.current?.focus();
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

  const check = useMemo(() => checkForm(form, target.snapshot.duration, new Date()), [form, target.snapshot.duration]);
  const existing = target.existing[form.platform] ?? null;

  const set = (field: FormField) => (e: { target: { value: string } }) => {
    setForm((f) => ({ ...f, [field]: e.target.value }));
    setFailure(null);
  };

  /** Autre plateforme : ses chiffres déjà saisis, sinon un formulaire vierge (dates gardées). */
  const choosePlatform = (platform: Platform) => {
    const saved = target.existing[platform] ?? null;
    setForm((f) =>
      saved ? formFrom(saved, platform, new Date()) : { ...formFrom(null, platform, new Date()), publishedOn: f.publishedOn },
    );
    setTouched(false);
    setFailure(null);
    setConfirmDelete(false);
  };

  const removeExisting = async () => {
    if (!existing || saving) return;
    if (!confirmDelete) return setConfirmDelete(true);
    setSaving(true);
    try {
      await onDelete(existing);
      onClose();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  // Ouverts aussi quand un chiffre facultatif est déjà rempli ou en erreur.
  const showMore = moreOpen || OPTIONAL.some((f) => form[f] || (touched && check.errors[f]));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setTouched(true);
    if (!check.values || saving) return;
    setSaving(true);
    setFailure(null);
    const now = Date.now();
    try {
      await onSave({
        ...check.values,
        projectId: target.projectId,
        clipId: target.clipId,
        // Note figée au premier relevé du clip (toutes plateformes) : la prédiction ne change plus ensuite.
        snapshot: existing?.snapshot ?? Object.values(target.existing).find(Boolean)?.snapshot ?? target.snapshot,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      });
      onClose();
    } catch (err) {
      setFailure(err instanceof Error ? err.message : String(err));
      setSaving(false);
    }
  };

  const errorOf = (field: FormField) => (touched || form[field] ? check.errors[field] : undefined);
  const field = (
    name: FormField,
    label: string,
    options: { hint?: string; inputMode?: "numeric" | "decimal"; type?: "date"; required?: boolean; first?: boolean; placeholder?: string } = {},
  ) => {
    const error = errorOf(name);
    const id = `perf-${name}`;
    return (
      <div className="min-w-0">
        <label htmlFor={id} className={fieldLabel}>
          {label}
          {options.required && <span className="text-accent"> *</span>}
        </label>
        <input
          ref={options.first ? firstField : undefined}
          id={id}
          type={options.type ?? "text"}
          inputMode={options.inputMode}
          autoComplete="off"
          value={form[name]}
          placeholder={options.placeholder}
          onChange={set(name)}
          aria-invalid={error ? true : undefined}
          aria-describedby={error ? `${id}-error` : options.hint ? `${id}-hint` : undefined}
          className={`mt-1 h-10 w-full rounded-xl border bg-canvas px-3 text-sm tabular-nums text-fg placeholder:text-subtle focus:outline-none ${
            error ? "border-danger" : "border-line-strong focus:border-accent"
          }`}
        />
        {error ? (
          <p id={`${id}-error`} className="mt-1 text-[11px] text-danger">
            {error}
          </p>
        ) : (
          options.hint && (
            <p id={`${id}-hint`} className="mt-1 text-[11px] leading-snug text-subtle">
              {options.hint}
            </p>
          )
        )}
      </div>
    );
  };

  const s = target.snapshot;
  return (
    <div data-theme={theme} className={`fixed inset-0 z-50 grid place-items-center p-4 ${leaving ? "pointer-events-none" : ""}`}>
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
        aria-labelledby="perf-title"
        tabIndex={-1}
        className={`relative max-h-[92vh] w-full max-w-xl overflow-y-auto rounded-2xl border border-line bg-surface p-5 text-fg shadow-[var(--shadow-pop)] outline-none ${
          leaving ? "animate-pop-out" : "animate-pop-in"
        }`}
      >
        <button type="button" aria-label={t.common.close} onClick={onClose} className={iconButton("sm", "absolute right-3 top-3")}>
          <IconClose className="h-3.5 w-3.5" />
        </button>
        <h2 id="perf-title" className="pr-8 font-display text-lg font-bold tracking-tight">
          {existing ? tp.form.editTitle : tp.form.title}
        </h2>
        <p className="mt-0.5 truncate text-[13px] text-muted" title={s.label}>
          {s.label}
          <span className="text-subtle"> · {s.projectTitle}</span>
        </p>

        <form onSubmit={submit} noValidate className="mt-4 space-y-4">
          <div>
            <Segmented
              label={tp.platformLabel}
              options={PLATFORMS.map((p) => ({ value: p, label: tp.platforms[p] }))}
              value={form.platform}
              onChange={choosePlatform}
            />
            <p className="mt-1.5 text-[11px] leading-snug text-subtle">{tp.where[form.platform]}</p>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            {field("views", tp.form.views, { inputMode: "numeric", required: true, first: true, placeholder: "12 400" })}
            {field("publishedOn", tp.form.publishedOn, { type: "date", required: true })}
            {field("measuredOn", tp.form.measuredOn, { type: "date", required: true, hint: tp.form.measuredHint(ADVISED_AGE_DAYS) })}
          </div>

          <details open={showMore} onToggle={(e) => setMoreOpen(e.currentTarget.open)} className="group rounded-xl border border-line">
            <summary className="flex cursor-pointer list-none items-center justify-between px-3 py-2.5 text-[13px] font-medium text-muted hover:text-fg [&::-webkit-details-marker]:hidden">
              {tp.form.more}
              <IconChevronDown className="h-4 w-4 transition-transform group-open:rotate-180" />
            </summary>
            <div className="grid grid-cols-2 gap-3 border-t border-line p-3 sm:grid-cols-3">
              {field("likes", tp.form.likes, { inputMode: "numeric" })}
              {field("comments", tp.form.comments, { inputMode: "numeric" })}
              {field("shares", tp.form.shares, { inputMode: "numeric" })}
              {field("avgWatch", tp.form.avgWatch, { inputMode: "decimal" })}
              {field("retention", tp.form.retention, { inputMode: "decimal" })}
              {field("completion", tp.form.completion, { inputMode: "decimal" })}
            </div>
          </details>

          {check.warnings.length > 0 && (
            <ul className="space-y-1 rounded-xl border border-warning/40 bg-warning/10 p-3 text-xs text-fg" aria-live="polite">
              {check.warnings.map((w) => (
                <li key={w} className="flex items-start gap-1.5">
                  <IconAlert className="mt-px h-3.5 w-3.5 shrink-0 text-warning" />
                  {w}
                </li>
              ))}
            </ul>
          )}
          {failure && (
            <p role="alert" className="flex items-start gap-1.5 text-xs text-danger">
              <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
              {failure}
            </p>
          )}
          {touched && !check.values && !failure && (
            <p role="alert" className="text-xs text-danger">
              {tp.form.fixErrors}
            </p>
          )}

          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {existing && (
              <button type="button" onClick={() => void removeExisting()} disabled={saving} className={button("danger", "md")}>
                {confirmDelete ? tp.form.confirmDelete : tp.form.delete}
              </button>
            )}
            <div className="ml-auto flex gap-2">
              <button type="button" onClick={onClose} className={button("ghost", "md")}>
                {t.common.cancel}
              </button>
              <button type="submit" disabled={saving} className={button("primary", "md")}>
                {saving && <IconSpinner className="h-4 w-4" />}
                {tp.form.save}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
