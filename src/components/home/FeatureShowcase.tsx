import type { ReactNode } from "react";
import { FEATURES, type FeatureStatus } from "@/content/features";

const STATUS_DOT: Record<FeatureStatus, string> = {
  available: "bg-success",
  partial: "bg-warning",
  soon: "border border-dashed border-subtle",
};

/**
 * Les trois étapes (Extraction, Montage, Exportation), présentées comme un parcours.
 * Au survol d'une étape : son filet supérieur se remplit d'orange et son numéro s'allume.
 * Le contenu (textes, pastilles, état) se modifie dans src/content/features.ts.
 */
export default function FeatureShowcase({ aside }: { aside?: ReactNode }) {
  return (
    <section className="border-y border-line bg-surface/40" aria-labelledby="steps-title">
      <div className="mx-auto max-w-5xl px-4 py-[clamp(8px,2vh,32px)] sm:px-6">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="steps-title" className="font-display text-base font-bold tracking-tight">
            De la vidéo longue au clip publié
          </h2>
          {aside}
        </div>
        <ol className="mt-[clamp(8px,1.6vh,24px)] grid gap-6 md:grid-cols-3 md:gap-8">
          {FEATURES.map((f) => (
            <li key={f.key} className="group relative pt-3">
              {/* Filet supérieur : gris, puis orange au survol. */}
              <span aria-hidden="true" className="absolute inset-x-0 top-0 h-px bg-line-strong" />
              <span
                aria-hidden="true"
                className="absolute inset-x-0 top-0 h-px origin-left scale-x-0 bg-accent transition-transform duration-500 ease-out-soft group-hover:scale-x-100"
              />
              <p className="flex items-center gap-2.5">
                <span className="font-display text-[13px] font-bold tabular-nums text-subtle transition-colors duration-300 group-hover:text-accent">
                  {f.number}
                </span>
                <span className="font-display text-base font-bold tracking-tight">{f.title}</span>
              </p>
              <p className="mt-1 text-[12.5px] leading-snug text-muted">{f.text}</p>
              <ul className="mt-1.5 flex flex-wrap gap-x-3 gap-y-0.5">
                {f.tech.map((t) => (
                  <li key={t} className="flex items-center gap-1.5 text-[12px] text-fg">
                    <span aria-hidden="true" className="h-1 w-1 rounded-full bg-subtle" />
                    {t}
                  </li>
                ))}
              </ul>
              <p className="mt-1.5 flex items-center gap-2 text-[12px] leading-snug text-subtle">
                <span aria-hidden="true" className={`h-2 w-2 shrink-0 rounded-full ${STATUS_DOT[f.status]}`} />
                {f.statusLabel}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
