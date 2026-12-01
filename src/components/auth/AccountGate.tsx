"use client";

/**
 * Garde des pages réservées aux comptes (montage, export) : tant que la session n'est pas
 * confirmée, rien n'est affiché ; sans compte, la page est remplacée par une invitation à se
 * connecter et la fenêtre de connexion s'ouvre. Les outils de montage ne sont alors jamais chargés
 * (raccourcis clavier compris), même en tapant l'adresse directement.
 */
import Link from "next/link";
import { useEffect, useRef, type ReactNode } from "react";
import { button } from "@/components/ui/button";
import { IconScissors, IconSpinner } from "@/components/ui/icons";
import { routeAccess, type JourneyRoute } from "@/lib/journey";
import { useAuth } from "@/state/auth";
import { useProject } from "@/state/project";
import { t } from "@/i18n";

export default function AccountGate({ route, children }: { route: JourneyRoute; children: ReactNode }) {
  const { status, requireAccount } = useAuth();
  const { state } = useProject();
  const access = routeAccess(route, status);

  // Accès direct sans compte : la fenêtre de connexion s'ouvre une fois.
  const asked = useRef(false);
  useEffect(() => {
    if (access !== "sign-in" || asked.current) return;
    asked.current = true;
    requireAccount(t.gate.reason);
  }, [access, requireAccount]);

  if (access === "wait") {
    return (
      <main className="grid flex-1 place-items-center" aria-busy="true">
        <IconSpinner className="h-5 w-5 text-muted" />
      </main>
    );
  }
  if (access === "sign-in") {
    return (
      <main className="grid flex-1 place-items-center px-6 py-20">
        <div className="max-w-sm text-center">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-card border border-line bg-surface text-muted">
            <IconScissors className="h-5 w-5" />
          </span>
          <h1 className="mt-5 font-display text-heading-sm font-semibold tracking-tight">{t.gate.title}</h1>
          <p className="mt-2 text-lead leading-relaxed text-muted">
            {t.gate.text}
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => requireAccount(t.gate.reason)} className={button("primary", "lg")}>
              {t.common.signIn}
            </button>
            <Link href={state.source ? "/resultats" : "/"} className={button("secondary", "lg")}>
              {state.source ? t.gate.seeClips : t.common.home}
            </Link>
          </div>
        </div>
      </main>
    );
  }
  return <>{children}</>;
}
