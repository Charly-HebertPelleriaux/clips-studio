/**
 * Illustration de la page d'accueil : ce que fait Clips Studio, en une image.
 * En haut, la piste d'une vidéo longue (forme d'onde) où trois passages s'allument en orange ;
 * en dessous, les trois clips verticaux 9:16 qui en sortent, avec un sous-titre karaoké dans la
 * police des sous-titres exportés (TikTok Sans).
 *
 * Purement décoratif (aria-hidden) : il redit le titre. Une seule animation, au chargement
 * (les passages s'allument, puis les clips apparaissent), coupée si le système demande moins
 * d'animations (règle globale de globals.css). Tout en CSS, aucune image à charger.
 */

/** Forme d'onde stable (même dessin à chaque affichage, pas d'aléatoire au rendu). */
const BARS = Array.from({ length: 72 }, (_, i) => {
  const v = 0.35 + 0.3 * Math.sin(i * 0.55) + 0.2 * Math.sin(i * 1.7 + 1) + 0.15 * Math.sin(i * 0.13 + 2);
  return Math.max(0.12, Math.min(1, v));
});

/** Passages extraits : début et fin sur la piste (fractions), légende du clip. */
const CLIPS = [
  { from: 0.12, to: 0.22, words: ["personne", "n'y", "croyait"], lit: 1, tone: "from-[#2b2f3a] to-[#1b1d24]", time: "0:42" },
  { from: 0.46, to: 0.55, words: ["et", "là,", "tout", "bascule"], lit: 3, tone: "from-[#3a2a26] to-[#1f1a1a]", time: "0:35" },
  { from: 0.74, to: 0.86, words: ["le", "vrai", "secret"], lit: 2, tone: "from-[#263334] to-[#191f21]", time: "0:51" },
];

export default function HeroVisual() {
  return (
    <div aria-hidden="true" className="relative w-full max-w-[460px] select-none">
      {/* Vidéo longue : forme d'onde et passages retenus. */}
      <div className="rounded-2xl border border-line bg-surface/80 px-4 pb-3 pt-3.5">
        <div className="flex items-center justify-between text-[11px] tabular-nums text-subtle">
          <span className="font-medium text-muted">Vidéo source</span>
          <span>1:24:07</span>
        </div>
        <div className="relative mt-2 flex h-[clamp(28px,6vh,48px)] items-center gap-[3px]">
          {BARS.map((h, i) => {
            const at = (i + 0.5) / BARS.length;
            const clip = CLIPS.findIndex((c) => at >= c.from && at <= c.to);
            return (
              <span
                key={i}
                className={`flex-1 rounded-full ${clip >= 0 ? "hero-lit bg-line-strong" : "bg-line-strong"}`}
                style={{ height: `${h * 100}%`, animationDelay: clip >= 0 ? `${300 + clip * 260}ms` : undefined }}
              />
            );
          })}
        </div>
      </div>

      {/* Liens entre les passages et leurs clips. */}
      <svg viewBox="0 0 460 44" preserveAspectRatio="none" className="block h-[clamp(24px,5vh,44px)] w-full overflow-visible">
        {CLIPS.map((c, i) => {
          const x1 = 16 + ((c.from + c.to) / 2) * 428;
          const x2 = 460 * ((i + 0.5) / CLIPS.length);
          return (
            <path
              key={i}
              d={`M ${x1} 0 C ${x1} 26, ${x2} 18, ${x2} 44`}
              fill="none"
              stroke="var(--color-accent)"
              strokeOpacity="0.55"
              strokeWidth="1.5"
              strokeDasharray="3 4"
              vectorEffect="non-scaling-stroke"
              className="hero-link"
              style={{ animationDelay: `${420 + i * 260}ms` }}
            />
          );
        })}
      </svg>

      {/* Les clips verticaux. */}
      <div className="grid grid-cols-3 gap-4 px-1">
        {CLIPS.map((c, i) => (
          <div key={i} className="hero-clip mx-auto w-full max-w-[min(124px,14.5vh)]" style={{ animationDelay: `${560 + i * 260}ms` }}>
            <div
              className={`relative aspect-[9/16] overflow-hidden rounded-xl border border-line-strong bg-gradient-to-b ${c.tone} shadow-[var(--shadow-pop)]`}
            >
              {/* Silhouette du sujet, cadré au centre comme le fait le montage automatique. */}
              <span className="absolute left-1/2 top-[30%] h-[22%] w-[38%] -translate-x-1/2 rounded-full bg-white/[0.07]" />
              <span className="absolute left-1/2 top-[50%] h-[40%] w-[70%] -translate-x-1/2 rounded-t-[45%] bg-white/[0.05]" />
              {/* Sous-titre karaoké : le mot prononcé est surligné. */}
              <p className="absolute inset-x-1.5 bottom-[18%] flex flex-wrap justify-center gap-x-[3px] gap-y-0.5 text-center font-[family-name:var(--font-captions)] text-[10px] font-extrabold leading-tight text-white [text-shadow:0_1px_2px_rgb(0_0_0/0.6)]">
                {c.words.map((w, k) => (
                  <span key={k} className={k === c.lit ? "rounded-[3px] bg-accent px-[3px] text-on-accent [text-shadow:none]" : ""}>
                    {w}
                  </span>
                ))}
              </p>
              <span className="absolute left-1.5 top-1.5 rounded-md bg-black/45 px-1.5 py-px text-[9px] font-semibold tabular-nums text-white/85">
                {c.time}
              </span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
