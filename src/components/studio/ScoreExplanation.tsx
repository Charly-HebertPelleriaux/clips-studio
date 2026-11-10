"use client";

/**
 * « Pourquoi cette note ? » : explication de la note d'un moment proposé, tirée des données du
 * passage (lib/ai/explain.ts). Partagé par le panneau « Moments forts » du studio et la page Résultats.
 */
import type { Moment } from "@/lib/ai/moments";
import { explainMoment } from "@/lib/ai/explain";
import type { Transcript } from "@/lib/ai/transcript";
import { formatTime } from "@/lib/time";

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
          <p className="font-semibold text-success">Points forts</p>
          <ul className="list-disc pl-4">
            {x.strengths.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {x.weaknesses.length > 0 && (
        <div>
          <p className="font-semibold text-warning">Points faibles</p>
          <ul className="list-disc pl-4">
            {x.weaknesses.map((s) => (
              <li key={s}>{s}</li>
            ))}
          </ul>
        </div>
      )}
      {a && (a.interests.length > 0 || a.connivance) && (
        <div>
          <p className="font-semibold text-fg">Public visé</p>
          {a.interests.length > 0 && <p>Intérêts : {a.interests.join(", ")}</p>}
          {a.prerequisites && <p>Prérequis : {a.prerequisites}</p>}
          {a.motivation && <p>Attente : {a.motivation}</p>}
          {a.connivance && <p>Connivence : {a.connivance}</p>}
        </div>
      )}
      {x.rows.length > 0 && (
        <div>
          <p className="font-semibold text-fg">Détail de la note</p>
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
                  <span className="text-subtle"> · {p.source === "mesure" ? "mesuré" : "estimé"}</span>
                </span>
                <span>−{p.points}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      {x.measured.length > 0 && (
        <div>
          <p className="font-semibold text-fg">Mesuré</p>
          <p>{x.measured.join(" · ")}</p>
        </div>
      )}
      {e?.progression && (
        <div>
          <p className="font-semibold text-fg">Progression</p>
          <p>{e.progression}</p>
        </div>
      )}
      {e && e.cuts.length > 0 && (
        <div>
          <p className="font-semibold text-fg">Coupes suggérées</p>
          <ul>
            {e.cuts.map((c) => (
              <li key={`${c.start}-${c.end}`} className="tabular-nums">
                {formatTime(c.start, false)} – {formatTime(c.end, false)} · {c.reason}
              </li>
            ))}
          </ul>
          <p className="mt-0.5 text-subtle">À retirer à la main pour l&apos;instant.</p>
        </div>
      )}
    </div>
  );
}
