"use client";

import { FEATURES } from "@/content/features";
import { t } from "@/i18n";

/**
 * Les trois étapes (Extraction, Montage, Exportation), centrées et symétriques : un repère
 * numéroté, un titre, une phrase. Une fine ligne relie les repères (c'est un vrai parcours).
 * Les étapes sont listées dans src/content/features.ts, leurs textes dans i18n/ (t.home.features).
 */
export default function FeatureShowcase() {
  return (
    <section className="border-t border-line" aria-labelledby="steps-title">
      <h2 id="steps-title" className="sr-only">
        {t.home.stepsTitle}
      </h2>
      <ol className="mx-auto grid max-w-5xl gap-8 px-5 py-[clamp(20px,4.5vh,52px)] sm:px-8 md:grid-cols-3 md:gap-12">
        {FEATURES.map((f, i) => (
          <li key={f.key} className="relative flex flex-col items-center text-center">
            {/* Ligne vers l'étape suivante : du bord du repère au bord du repère suivant. */}
            {i < FEATURES.length - 1 && (
              <span
                aria-hidden="true"
                className="absolute left-[calc(50%+1.75rem)] top-[1.125rem] hidden h-px w-[calc(100%+3rem-3.5rem)] bg-line md:block"
              />
            )}
            <span className="grid h-9 w-9 place-items-center rounded-full border border-line-strong font-display text-sm font-bold tabular-nums text-accent">
              {i + 1}
            </span>
            <h3 className="mt-3 font-display text-base font-bold tracking-tight">{t.home.features[i]?.title}</h3>
            <p className="mt-1.5 max-w-[32ch] text-balance text-[13px] leading-relaxed text-muted">{t.home.features[i]?.text}</p>
          </li>
        ))}
      </ol>
    </section>
  );
}
