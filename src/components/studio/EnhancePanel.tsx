"use client";

/**
 * Amélioration de la qualité du clip (dans l'onglet Exportation). Un interrupteur, désactivé par
 * défaut : rien n'est analysé ni calculé tant que l'utilisateur ne l'a pas activé. Une fois activé,
 * le moteur mesure la source (quelques images du clip) et choisit seul : rien, netteté HD ou IA.
 * « Réglages » (replié) : forcer Rapide / IA, et comparer avant / après sur une image du clip.
 * Le traitement lui-même a lieu à l'export (lib/enhance, carte graphique de l'utilisateur).
 */
import { memo, useEffect, useRef, useState } from "react";
import Segmented from "@/components/ui/Segmented";
import Switch from "@/components/ui/Switch";
import { fieldLabel } from "@/components/ui/button";
import { IconAlert } from "@/components/ui/icons";
import { t } from "@/i18n";
import type { Clip } from "@/lib/edit-plan";
import type { ClipEnhance, EnhanceChoice } from "@/lib/enhance/analyze";
import type { EnhanceDiagnosis } from "@/lib/enhance/session";
import { aiEnhanceAllowed } from "@/lib/offer";
import { useAuth } from "@/state/auth";
import { useProject } from "@/state/project";

const DEFAULT: ClipEnhance = { enabled: true, choice: "auto" };

function formatEstimate(seconds: number): string {
  return seconds >= 90 ? t.enhance.minutes(Math.round(seconds / 60)) : t.enhance.seconds(Math.max(1, Math.round(seconds / 5) * 5));
}

function EnhancePanel({ clip, disabled }: { clip: Clip; disabled: boolean }) {
  const { state, updateActive } = useProject();
  const { offer } = useAuth();
  const file = state.source?.file ?? null;
  const enhance = clip.enhance;
  const enabled = Boolean(enhance?.enabled);
  const choice: EnhanceChoice = enhance?.choice ?? "auto";
  const aiAllowed = aiEnhanceAllowed(offer);
  const [open, setOpen] = useState(false);
  const [diag, setDiag] = useState<EnhanceDiagnosis | "error" | null>(null);

  // Ce qui change le diagnostic : bornes, cadrage, choix, droits. Rien n'est lancé si c'est désactivé.
  const key = enabled && file ? JSON.stringify([file.name, file.size, clip.start, clip.end, clip.composition?.segments ?? null, clip.framing, choice, aiAllowed]) : null;
  useEffect(() => {
    if (!key || !file) {
      setDiag(null);
      return;
    }
    let live = true;
    setDiag(null);
    const timer = setTimeout(() => {
      import("@/lib/enhance/session")
        .then(({ diagnose }) => diagnose(file, clip, { choice, aiAllowed }))
        .then((d) => live && setDiag(d))
        .catch((e) => {
          console.error(e);
          if (live) setDiag("error");
        });
    }, 300);
    return () => {
      live = false;
      clearTimeout(timer);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` résume tout ce qui compte.
  }, [key]);

  const set = (patch: Partial<ClipEnhance>) => updateActive({ enhance: { ...(enhance ?? DEFAULT), ...patch } });
  const toggle = (on: boolean) => (on ? set({ enabled: true }) : updateActive({ enhance: enhance ? { ...enhance, enabled: false } : undefined }));

  const d = diag && diag !== "error" ? diag : null;
  const plan = d?.plan;
  const traits = d
    ? (["compressed", "noisy", "soft", "clean-source"] as const).filter((r) => d.plan.reasons.includes(r)).map((r) => t.enhance.traits[r])
    : [];

  return (
    <div className="mb-3 rounded-field border border-line bg-raised/40 px-3 py-2.5">
      <div className="flex items-center justify-between gap-3">
        <p className={fieldLabel}>{t.enhance.title}</p>
        <Switch checked={enabled} onChange={toggle} disabled={disabled} label={t.enhance.label} />
      </div>
      {enabled && (
        <div className="mt-1.5 space-y-1 text-caption leading-snug text-subtle" aria-live="polite">
          {diag === null && <p>{t.enhance.analysing}</p>}
          {diag === "error" && <p className="text-warning">{t.enhance.analysisFailed}</p>}
          {d && plan && (
            <>
              <p>{t.enhance.source(d.metrics.width, d.metrics.height, d.metrics.scale.toFixed(1).replace(".", t.units.decimal))}</p>
              {plan.method === "none" ? (
                <p className={plan.reasons.includes("no-gpu") ? "text-warning" : undefined}>
                  {plan.reasons.includes("no-gpu") ? t.enhance.noGpu : t.enhance.enoughPixels}
                </p>
              ) : (
                <>
                  <p className="text-ui text-fg">
                    <span className="font-semibold">{t.enhance.methods[plan.method]}</span>
                  </p>
                  {traits.length > 0 && <p>{t.enhance.quality(traits.join(", "))}</p>}
                  {plan.reasons.includes("ai-locked") && <p>{t.enhance.aiLocked}</p>}
                  {plan.reasons.includes("small-scale") && <p>{t.enhance.smallScale}</p>}
                  {plan.reasons.includes("ai-too-slow") && d.aiSeconds != null && <p>{t.enhance.aiTooSlow(formatEstimate(d.aiSeconds))}</p>}
                  {d.seconds !== null && plan.method === "ai" && <p>{t.enhance.estimate(formatEstimate(d.seconds))}</p>}
                  {plan.degraded && (
                    <p className="flex items-start gap-1.5 text-warning">
                      <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
                      {t.enhance.degraded}
                    </p>
                  )}
                </>
              )}
            </>
          )}
          <button
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((o) => !o)}
            className="rounded text-caption font-semibold text-muted underline-offset-2 transition-colors hover:text-fg hover:underline"
          >
            {t.enhance.settings} {open ? "▴" : "▾"}
          </button>
          {open && (
            <div className="space-y-2.5 pt-1">
              <Segmented<EnhanceChoice>
                label={t.enhance.choice}
                options={(["auto", "classic", "ai"] as const).map((v) => ({ value: v, label: t.enhance.choices[v] }))}
                value={choice}
                onChange={(v) => set({ choice: v })}
              />
              {file && plan && plan.method !== "none" && <Compare clip={clip} file={file} diag={d!} />}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/** Avant / après sur l'image du milieu du clip, au pixel près (zoom 100 %), sur demande. */
function Compare({ clip, file, diag }: { clip: Clip; file: File; diag: EnhanceDiagnosis }) {
  const [status, setStatus] = useState<"idle" | "busy" | "ready" | "error">("idle");
  const [split, setSplit] = useState(50);
  const images = useRef<{ before: string; after: string } | null>(null);
  const planKey = JSON.stringify(diag.plan);

  useEffect(() => {
    setStatus("idle");
    if (images.current) {
      URL.revokeObjectURL(images.current.before);
      URL.revokeObjectURL(images.current.after);
      images.current = null;
    }
  }, [planKey, clip.start, clip.end]);
  useEffect(
    () => () => {
      if (images.current) {
        URL.revokeObjectURL(images.current.before);
        URL.revokeObjectURL(images.current.after);
      }
    },
    [],
  );

  const run = async () => {
    setStatus("busy");
    try {
      const { renderComparison } = await import("@/lib/enhance/compare");
      const r = await renderComparison(file, clip, diag.plan);
      images.current = { before: URL.createObjectURL(r.before), after: URL.createObjectURL(r.after) };
      setStatus("ready");
    } catch (e) {
      console.error(e);
      setStatus("error");
    }
  };

  if (status !== "ready" || !images.current) {
    return (
      <div>
        <button
          type="button"
          onClick={run}
          disabled={status === "busy"}
          className="rounded text-caption font-semibold text-accent underline-offset-2 transition-colors hover:underline disabled:opacity-60"
        >
          {status === "busy" ? t.enhance.comparing : t.enhance.compare}
        </button>
        {status === "error" && <p className="mt-1 text-warning">{t.enhance.compareFailed}</p>}
      </div>
    );
  }
  return (
    <figure>
      <div className="relative aspect-square w-full overflow-hidden rounded-control border border-line bg-band">
        {/* eslint-disable-next-line @next/next/no-img-element -- images locales (blob:) */}
        <img src={images.current.after} alt={t.enhance.after} className="absolute inset-0 h-full w-full object-cover" />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={images.current.before}
          alt={t.enhance.before}
          className="absolute inset-0 h-full w-full object-cover"
          style={{ clipPath: `inset(0 ${100 - split}% 0 0)` }}
        />
        <div aria-hidden="true" className="pointer-events-none absolute inset-y-0 w-px bg-white/80" style={{ left: `${split}%` }} />
        <span className="absolute left-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-micro font-semibold text-white">{t.enhance.before}</span>
        <span className="absolute right-1.5 top-1.5 rounded bg-black/60 px-1.5 py-0.5 text-micro font-semibold text-white">{t.enhance.after}</span>
        <input
          type="range"
          min={0}
          max={100}
          value={split}
          onChange={(e) => setSplit(Number(e.target.value))}
          aria-label={t.enhance.compare}
          className="absolute inset-0 w-full cursor-ew-resize opacity-0"
          // En style direct : la hauteur globale des curseurs (20 px, globals.css) l'emporte sur h-full.
          style={{ height: "100%" }}
        />
      </div>
      <figcaption className="mt-1 text-micro text-subtle">{t.enhance.compareHint}</figcaption>
    </figure>
  );
}

export default memo(EnhancePanel);
