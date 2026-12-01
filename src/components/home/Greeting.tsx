"use client";

import { useEffect, useState } from "react";
import { buildGreeting, type Greeting as GreetingText } from "@/lib/greeting";
import { registerVisit } from "@/lib/visit-history";
import { useProject } from "@/state/project";

/**
 * Phrase d'accueil personnalisée, calculée dans le navigateur à l'ouverture. La place est
 * réservée dès le départ pour que la page ne « saute » pas. La marge retranche `--decalage-titre`
 * (défini dans app/page.tsx), l'espace vide que la police du titre laisse au-dessus des lettres.
 */
export default function Greeting() {
  const { state } = useProject();
  const [greeting, setGreeting] = useState<GreetingText | null>(null);

  const projectName = state.source?.file.name ?? null;
  const clipCount = state.clips.length;

  useEffect(() => {
    setGreeting(
      buildGreeting({
        now: new Date(),
        history: registerVisit(),
        openProject: projectName ? { name: projectName, clips: clipCount } : null,
      }),
    );
  }, [projectName, clipCount]);

  return (
    <div className="mb-[calc(clamp(12px,3vh,40px)_-_var(--decalage-titre,0px))] min-h-6" aria-live="polite">
      <p
        className={`flex flex-wrap items-baseline justify-center gap-x-2 gap-y-0.5 transition-[opacity,transform] duration-300 ${
          greeting ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"
        }`}
      >
        {greeting && (
          <>
            <span className="font-display text-lead font-semibold text-fg">{greeting.title}</span>
            <span className="text-body text-muted">{greeting.subtitle}</span>
          </>
        )}
      </p>
    </div>
  );
}
