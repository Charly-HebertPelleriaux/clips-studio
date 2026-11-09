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
 * Elle est centrée verticalement entre le haut de la page et le grand titre : la marge du bas
 * retranche `--decalage-titre` (défini dans app/page.tsx), l'espace vide que la police du titre
 * laisse au-dessus des lettres, qui grandit avec la taille du titre.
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
      className="mb-[calc(36.75px_-_var(--decalage-titre,0px))] min-h-12 md:mb-[calc(64.75px_-_var(--decalage-titre,0px))]"
      aria-live="polite"
    >
      <div
        className={`transition-all duration-500 ease-out-soft ${
          greeting ? "translate-y-0 opacity-100" : "translate-y-1 opacity-0"
        }`}
      >
        {greeting && (
          <>
            <p className="font-display text-base font-semibold text-fg">{greeting.title}</p>
            <p className="mt-1 text-sm text-muted">
              {greeting.subtitle}
              {greeting.action && (
                <Link
                  href={greeting.action.href}
                  className="ml-2 inline-flex items-center gap-1 rounded font-semibold text-accent hover:text-accent-hover"
                >
                  {greeting.action.label}
                  <IconArrowRight className="h-3.5 w-3.5" />
                </Link>
              )}
            </p>
          </>
        )}
      </div>
    </div>
  );
}
