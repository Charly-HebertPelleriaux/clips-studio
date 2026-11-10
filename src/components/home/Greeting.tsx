"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { IconArrowRight } from "@/components/ui/icons";
import { buildGreeting, type Greeting as GreetingText } from "@/lib/greeting";
import { registerVisit } from "@/lib/visit-history";
import { useProject } from "@/state/project";

/**
 * Phrase d'accueil personnalisée, calculée dans le navigateur à l'ouverture.
 * La place est réservée dès le départ pour éviter que la page « saute ».
 *
 * L'écart avec le grand titre suit la hauteur de l'écran (page d'accueil sur un seul écran) ; la
 * marge retranche `--decalage-titre` (défini dans app/page.tsx), l'espace vide que la police du
 * titre laisse au-dessus des lettres, qui grandit avec la taille du titre.
 */
export default function Greeting() {
  const { state } = useProject();
  const [greeting, setGreeting] = useState<GreetingText | null>(null);

  const projectName = state.source?.file.name ?? null;
  const clipCount = state.clips.length;

  useEffect(() => {
    const history = registerVisit();
    setGreeting(
      buildGreeting({
        now: new Date(),
        history,
        openProject: projectName ? { name: projectName, clips: clipCount } : null,
      }),
    );
  }, [projectName, clipCount]);

  return (
    <div
      className="mb-[calc(clamp(12px,3vh,40px)_-_var(--decalage-titre,0px))] min-h-6"
      aria-live="polite"
    >
      <div
        className={`transition-[opacity,transform] duration-300 ${
          greeting ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"
        }`}
      >
        {greeting && (
          <>
            {/* Titre et sous-titre sur une ligne, centrés (accueil sur un seul écran) ; ils passent à la ligne si besoin. */}
            <p className="flex flex-wrap items-baseline justify-center gap-x-2 gap-y-0.5">
              <span className="font-display text-base font-semibold text-fg">{greeting.title}</span>
              <span className="text-sm text-muted">
              {greeting.subtitle}
              {greeting.action && (
                <Link
                  href={greeting.action.href}
                  className="ml-2 inline-flex items-center gap-1 rounded font-semibold text-accent transition-colors hover:text-accent-hover"
                >
                  {greeting.action.label}
                  <IconArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
              </span>
            </p>
          </>
        )}
      </div>
    </div>
  );
}
