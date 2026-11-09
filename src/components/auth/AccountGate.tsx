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

const REASON = "Connectez-vous pour monter et exporter vos clips : c'est gratuit.";

export default function AccountGate({ route, children }: { route: JourneyRoute; children: ReactNode }) {
  const { status, requireAccount } = useAuth();
  const { state } = useProject();
  const access = routeAccess(route, status);

  // Accès direct sans compte : la fenêtre de connexion s'ouvre une fois.
  const asked = useRef(false);
  useEffect(() => {
    if (access !== "sign-in" || asked.current) return;
    asked.current = true;
    requireAccount(REASON);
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
        <div className="max-w-sm text-center animate-fade-in">
          <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl border border-line bg-surface text-muted">
            <IconScissors className="h-5 w-5" />
          </span>
          <h1 className="mt-5 font-display text-xl font-bold tracking-tight">Le montage demande un compte</h1>
          <p className="mt-2 text-[15px] leading-relaxed text-muted">
            Connectez-vous avec un lien reçu par e-mail (gratuit, sans mot de passe) pour monter, sous-titrer et
            exporter vos clips.
          </p>
          <div className="mt-7 flex flex-wrap justify-center gap-2">
            <button type="button" onClick={() => requireAccount(REASON)} className={button("primary", "lg")}>
              Se connecter
            </button>
            <Link href={state.source ? "/resultats" : "/"} className={button("secondary", "lg")}>
              {state.source ? "Voir les clips détectés" : "Accueil"}
            </Link>
          </div>
        </div>
      </main>
    );
  }
  return <>{children}</>;
}
