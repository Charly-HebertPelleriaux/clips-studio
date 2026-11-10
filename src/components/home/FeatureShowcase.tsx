import type { ReactNode } from "react";
import { FEATURES, type FeatureStatus } from "@/content/features";

const STATUS_DOT: Record<FeatureStatus, string> = {
  available: "bg-success",
  partial: "bg-warning",
  soon: "border border-dashed border-subtle",
};

/**
 * Les trois étapes (Extraction, Montage, Exportation), présentées comme une chaîne de
 * production : trois repères numérotés reliés par une ligne, car c'est un vrai parcours.
 * Le contenu (textes, pastilles, état) se modifie dans src/content/features.ts.
 */
export default function FeatureShowcase({ aside }: { aside?: ReactNode }) {
  return (
    <section className="border-t border-line bg-surface/40" aria-labelledby="steps-title">
      <div className="mx-auto max-w-6xl px-5 py-[clamp(10px,2vh,30px)] sm:px-8 @6xl:px-0">
        <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
          <h2 id="steps-title" className="font-display text-[15px] font-bold tracking-tight">
            De la vidéo longue au clip publié
          </h2>
          {aside}
        </div>

        <ol className="mt-[clamp(8px,1.4vh,22px)] grid gap-6 md:grid-cols-3 md:gap-10">
          {FEATURES.map((f, i) => (
            <li key={f.key} className="relative">
              <p className="flex items-center gap-3">
                <span className="relative grid h-6 w-6 shrink-0 place-items-center rounded-full border border-line-strong bg-canvas font-display text-[11px] font-bold tabular-nums text-accent">
                  {Number(f.number)}
                </span>
                <span className="font-display text-base font-bold tracking-tight">{f.title}</span>
                {/* La ligne qui mène à l'étape suivante (ordinateur et tablette). */}
                {i < FEATURES.length - 1 && <span aria-hidden="true" className="hidden h-px flex-1 bg-line-strong md:block" />}
              </p>
              <p className="mt-1.5 max-w-[40ch] text-[13px] leading-snug text-muted">{f.text}</p>
              {/* Points clés : une ligne de texte (moins haute qu'une rangée de pastilles). */}
              <p className="mt-1.5 text-[12px] leading-snug text-fg/85">{f.tech.join(", ")}</p>
              <p className="mt-1.5 flex items-center gap-2 text-[12px] text-subtle">
                <span aria-hidden="true" className={`h-1.5 w-1.5 shrink-0 rounded-full ${STATUS_DOT[f.status]}`} />
                {f.statusLabel}
              </p>
            </li>
          ))}
        </ol>
      </div>
    </section>
  );
}
