"use client";

/**
 * « Pourquoi cette note ? » : explication de la note d'un moment proposé, tirée des données du
 * passage (lib/ai/explain.ts). Partagé par le panneau « Moments forts » du studio et la page Résultats.
 */
import type { Moment } from "@/lib/ai/moments";
import { explainMoment } from "@/lib/ai/explain";
import type { Transcript } from "@/lib/ai/transcript";
import { formatTime } from "@/lib/time";
import { t } from "@/i18n";

export default function ScoreExplanation({ moment, transcript }: { moment: Moment; transcript: Transcript | null }) {
  const x = explainMoment(moment, { words: transcript?.words, loudness: transcript?.loudness });
  const e = moment.editorial;
  const a = e?.audience;
  const row = "flex items-baseline justify-between gap-3";
  return (
    <div className="space-y-2.5 leading-snug">
      <p>{x.summary}</p>
      {x.strengths.length > 0 && (
        <div>
          <p className="font-semibold text-success">{t.moments.strengths}</p>
          <ul className="list-disc pl-4">
            {x.strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {x.weaknesses.length > 0 && (
        <div>
          <p className="font-semibold text-warning">{t.moments.weaknesses}</p>
          <ul className="list-disc pl-4">
            {x.weaknesses.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {a && (a.interests.length > 0 || a.connivance) && (
        <div>
          <p className="font-semibold text-fg">{t.moments.audience}</p>
          {a.interests.length > 0 && <p>{t.moments.interests(a.interests.join(", "))}</p>}
          {a.prerequisites && <p>{t.moments.prerequisites(a.prerequisites)}</p>}
          {a.motivation && <p>{t.moments.motivation(a.motivation)}</p>}
          {a.connivance && <p>{t.moments.connivance(a.connivance)}</p>}
        </div>
      )}
      {x.rows.length > 0 && (
        <div>
          <p className="font-semibold text-fg">{t.moments.breakdown}</p>
          <ul className="tabular-nums">
            {x.rows.map((r) => (
              <li key={r.label} className={row}>
                <span>
                  {r.label}
                  <span className="text-subtle"> · {r.source}</span>
                </span>
                <span>
                  {r.points}/{r.max}
                </span>
              </li>
            ))}
            {x.penalties.map((p) => (
              <li key={p.label} className={`${row} text-warning`}>
                <span>
                  {p.label}
                  <span className="text-subtle"> · {p.source === "mesure" ? t.score.measuredTag : t.score.estimatedTag}</span>
                </span>
                <span>−{p.points}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {x.measured.length > 0 && (
        <div>
          <p className="font-semibold text-fg">{t.moments.measured}</p>
          <p>{x.measured.join(" · ")}</p>
        </div>
      )}
      {e?.progression && (
        <div>
          <p className="font-semibold text-fg">{t.moments.progression}</p>
          <p>{e.progression}</p>
        </div>
      )}
      {e && e.cuts.length > 0 && (
        <div>
          <p className="font-semibold text-fg">{t.moments.suggestedCuts}</p>
          <ul>
            {e.cuts.map((c) => (
              <li key={`${c.start}-${c.end}`} className="tabular-nums">
                {formatTime(c.start, false)} – {formatTime(c.end, false)} · {c.reason}
              </li>
            ))}
          </ul>
          <p className="mt-0.5 text-subtle">{t.moments.cutsByHand}</p>
        </div>
      )}
    </div>
  );
}
