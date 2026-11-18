"use client";

/**
 * Lignes de réglage partagées par la page Paramètres et la fenêtre Préférences de montage :
 * groupe (titre + lignes séparées par un filet), ligne (nom, explication, commande), réglage
 * dépendant en retrait, et ligne d'état sous une explication. Les lignes basculent selon la largeur
 * de leur colonne (container queries) : la colonne qui les contient porte la classe « @container ».
 */
import type { ReactNode } from "react";
import { IconCheck } from "@/components/ui/icons";

/** Un groupe de réglages : titre, puis les lignes séparées par un filet. */
export function Group({ id, title, children }: { id: string; title?: string; children: ReactNode }) {
  return (
    <section aria-labelledby={title ? id : undefined} className="mt-9">
      {title && (
        <h3 id={id} className="mb-1 text-[13px] font-semibold text-subtle">
          {title}
        </h3>
      )}
      <div className="divide-y divide-line border-t border-line">{children}</div>
    </section>
  );
}

/**
 * Une ligne de réglage : nom et explication à gauche, commande à droite (dessous sur téléphone).
 * `below` : réglage qui dépend de celui-ci (intensité, couleur), affiché en retrait dessous.
 */
export function Row({
  label,
  hint,
  children,
  stack = false,
  wide = false,
  compact = false,
  below,
  id,
}: {
  label: string;
  hint?: ReactNode;
  children?: ReactNode;
  /** Commande sous le texte, sur toute la largeur (choix du thème…). */
  stack?: boolean;
  /** Commande large (choix entre plusieurs options) : à droite seulement si la colonne est assez large. */
  wide?: boolean;
  /** Petite commande (interrupteur) : toujours à droite, même sur téléphone. */
  compact?: boolean;
  below?: ReactNode;
  id?: string;
}) {
  return (
    <div className="py-4">
      <div className={stack ? "" : compact ? "flex items-start justify-between gap-5 @lg:items-center @lg:gap-8" : `flex flex-col gap-3 ${wide ? "@2xl:flex-row @2xl:items-center @2xl:justify-between @2xl:gap-8" : "@lg:flex-row @lg:items-center @lg:justify-between @lg:gap-8"}`}>
        <div className="min-w-0">
          <h4 id={id} className="text-sm font-medium text-fg">
            {label}
          </h4>
          {hint && <div className="mt-1 max-w-xl text-[13px] leading-relaxed text-muted">{hint}</div>}
        </div>
        {children && <div className={stack ? "mt-3.5" : compact ? "shrink-0 pt-0.5 @lg:pt-0" : "shrink-0"}>{children}</div>}
      </div>
      {below}
    </div>
  );
}

/** Réglage dépendant, en retrait sous le réglage principal. */
export function SubRow({ label, hint, id, children }: { label: string; hint?: string; id?: string; children: ReactNode }) {
  return (
    <div className="mt-4 flex animate-fade-in flex-col gap-3 rounded-xl bg-raised/50 px-4 py-3.5 @2xl:flex-row @2xl:items-center @2xl:justify-between @2xl:gap-6">
      <div className="min-w-0">
        <p id={id} className="text-[13px] font-medium text-fg">
          {label}
        </p>
        {hint && <p className="mt-0.5 text-[12.5px] leading-relaxed text-subtle">{hint}</p>}
      </div>
      <div className="shrink-0">{children}</div>
    </div>
  );
}

/** Ligne d'état sous l'explication (confirmation, erreur, avertissement). */
export function Note({ tone, children }: { tone: "warning" | "success" | "danger" | "subtle"; children: ReactNode }) {
  const color = { warning: "text-warning", success: "text-success", danger: "text-danger", subtle: "text-subtle" }[tone];
  return (
    <span role={tone === "danger" ? "alert" : tone === "success" ? "status" : undefined} className={`mt-1 flex items-center gap-1 ${color}`}>
      {tone === "success" && <IconCheck className="h-3.5 w-3.5" />}
      {children}
    </span>
  );
}
