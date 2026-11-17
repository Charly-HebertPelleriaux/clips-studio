"use client";

/**
 * Nuage de points : note initiale (horizontal) et résultat réel (vertical), un point par clip.
 * Vues en échelle logarithmique (quelques clips très vus écraseraient sinon tous les autres).
 * Une seule série : pas de légende, le titre de la section la nomme. Survol ou focus d'un point :
 * son clip et ses deux valeurs. Le tableau de la page donne les mêmes chiffres en texte.
 */
import { useState } from "react";
import { t } from "@/i18n";
import type { MetricId } from "@/lib/performance";
import { formatMetric } from "./format";

export interface ScatterPoint {
  key: string;
  label: string;
  score: number;
  value: number;
}

const W = 560;
const H = 240;
const PAD = { left: 52, right: 14, top: 12, bottom: 34 };

function niceLogTicks(min: number, max: number): number[] {
  const out: number[] = [];
  for (let e = Math.floor(Math.log10(Math.max(1, min))); e <= Math.ceil(Math.log10(Math.max(1, max))); e++) out.push(10 ** e);
  return out;
}

export default function ScoreScatter({ points, metric }: { points: ScatterPoint[]; metric: MetricId }) {
  const [hover, setHover] = useState<string | null>(null);
  const log = metric === "views";
  const values = points.map((p) => p.value);
  const rawMin = Math.min(...values);
  const rawMax = Math.max(...values);
  let ticks: number[];
  let yOf: (v: number) => number;
  const innerH = H - PAD.top - PAD.bottom;
  if (log) {
    ticks = niceLogTicks(rawMin, rawMax);
    const lo = Math.log10(ticks[0]);
    const hi = Math.log10(ticks[ticks.length - 1]);
    const span = hi - lo || 1;
    yOf = (v) => PAD.top + innerH - ((Math.log10(Math.max(1, v)) - lo) / span) * innerH;
  } else {
    const top = rawMax > 0 ? rawMax * 1.1 : 1;
    ticks = [0, top / 2, top];
    yOf = (v) => PAD.top + innerH - (v / top) * innerH;
  }
  const innerW = W - PAD.left - PAD.right;
  const xOf = (s: number) => PAD.left + (s / 100) * innerW;
  const active = points.find((p) => p.key === hover) ?? null;

  return (
    <figure className="relative">
      <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={t.performance.scatter.label(points.length)}>
        {/* Grille et axes discrets. */}
        {ticks.map((v) => (
          <g key={v}>
            <line x1={PAD.left} x2={W - PAD.right} y1={yOf(v)} y2={yOf(v)} stroke="var(--color-line)" strokeWidth={1} />
            <text x={PAD.left - 8} y={yOf(v)} dy="0.32em" textAnchor="end" fontSize={11} fill="var(--color-subtle)">
              {formatMetric(metric, v)}
            </text>
          </g>
        ))}
        {[0, 25, 50, 75, 100].map((s) => (
          <text key={s} x={xOf(s)} y={H - PAD.bottom + 16} textAnchor="middle" fontSize={11} fill="var(--color-subtle)">
            {s}
          </text>
        ))}
        <text x={PAD.left + innerW / 2} y={H - 4} textAnchor="middle" fontSize={11} fill="var(--color-muted)">
          {t.performance.scatter.xAxis}
        </text>
        {points.map((p) => {
          const on = p.key === hover;
          return (
            <g
              key={p.key}
              tabIndex={0}
              role="img"
              aria-label={t.performance.scatter.point(p.label, p.score, formatMetric(metric, p.value))}
              onMouseEnter={() => setHover(p.key)}
              onMouseLeave={() => setHover((h) => (h === p.key ? null : h))}
              onFocus={() => setHover(p.key)}
              onBlur={() => setHover((h) => (h === p.key ? null : h))}
              className="cursor-default outline-none"
            >
              {/* Zone de survol plus grande que le point. */}
              <circle cx={xOf(p.score)} cy={yOf(p.value)} r={12} fill="transparent" />
              <circle
                cx={xOf(p.score)}
                cy={yOf(p.value)}
                r={on ? 6 : 4.5}
                fill="var(--color-accent)"
                stroke="var(--color-surface)"
                strokeWidth={2}
              />
            </g>
          );
        })}
      </svg>
      {active && (
        <figcaption
          className="pointer-events-none absolute z-10 max-w-[16rem] -translate-x-1/2 -translate-y-full rounded-lg border border-line bg-surface px-2.5 py-1.5 text-[11px] text-fg shadow-[var(--shadow-pop)]"
          style={{ left: `${(xOf(active.score) / W) * 100}%`, top: `${(yOf(active.value) / H) * 100}%`, marginTop: -10 }}
        >
          <span className="block truncate font-semibold">{active.label}</span>
          <span className="tabular-nums text-muted">
            {t.performance.scoreOf(active.score)} · {formatMetric(metric, active.value)}
          </span>
        </figcaption>
      )}
    </figure>
  );
}
