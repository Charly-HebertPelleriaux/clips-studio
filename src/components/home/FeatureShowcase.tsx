import { FEATURES, type FeatureStatus } from "@/content/features";

const STATUS_STYLE: Record<FeatureStatus, string> = {
  available: "bg-emerald-500/12 text-emerald-700",
  partial: "bg-amber-500/15 text-amber-700",
  soon: "bg-ink/6 text-ink-soft",
};

/**
 * Les trois étapes (Extraction, Montage, Exportation) en cartes.
 * Au survol : la carte s'élève, une barre orange apparaît en haut,
 * les pastilles techniques se colorent.
 * Le contenu (textes, pastilles, état) se modifie dans src/content/features.ts.
 */
export default function FeatureShowcase() {
  return (
    <section className="border-y border-line bg-white/50">
      <ol className="mx-auto grid max-w-6xl gap-4 px-6 py-16 md:grid-cols-3">
        {FEATURES.map((f) => (
          <li
            key={f.key}
            className="group relative flex flex-col overflow-hidden rounded-2xl border border-line bg-paper p-7 transition-all duration-300 hover:-translate-y-1 hover:border-ink/10 hover:bg-white hover:shadow-[0_18px_40px_-24px_rgba(22,21,26,0.45)]"
          >
            <span
              aria-hidden="true"
              className="absolute inset-x-0 top-0 h-1 origin-left scale-x-0 bg-accent transition-transform duration-300 group-hover:scale-x-100"
            />
            <span className="font-display text-sm font-bold text-accent">{f.number}</span>
            <h2 className="mt-3 font-display text-2xl font-bold">{f.title}</h2>
            <p className="mt-3 leading-relaxed text-ink-soft">{f.text}</p>
            <ul className="mt-5 flex flex-wrap gap-1.5">
              {f.tech.map((t) => (
                <li
                  key={t}
                  className="rounded-full border border-line px-2.5 py-0.5 text-xs font-medium text-ink transition-colors duration-300 group-hover:border-accent/40 group-hover:bg-accent/5"
                >
                  {t}
                </li>
              ))}
            </ul>
            <p className={`mt-auto pt-6 text-[11px] font-semibold`}>
              <span className={`inline-block rounded-full px-2.5 py-1 ${STATUS_STYLE[f.status]}`}>
                {f.statusLabel}
              </span>
            </p>
          </li>
        ))}
      </ol>
    </section>
  );
}
