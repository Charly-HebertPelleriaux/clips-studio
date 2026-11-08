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
    <div className="mb-6 min-h-[3.25rem]" aria-live="polite">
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
