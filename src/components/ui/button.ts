/**
 * Styles des boutons, partagés par toute l'application.
 * Utilisation : className={button("primary")} ou button("secondary", "sm", "w-full").
 *
 * - primary   : l'action principale de la zone (Analyser, Ajouter, Exporter).
 * - inverse   : passer à l'étape suivante (Exporter les clips, Télécharger).
 * - secondary : action secondaire (Lire l'extrait, Annuler).
 * - ghost     : action discrète (Modifier).
 * - danger    : supprimer.
 */
export type ButtonVariant = "primary" | "inverse" | "secondary" | "ghost" | "danger";
export type ButtonSize = "sm" | "md" | "lg";

const BASE =
  "inline-flex shrink-0 items-center justify-center gap-2 rounded-full font-semibold whitespace-nowrap " +
  // Durée et courbe : valeurs communes de app/globals.css (150 ms, --ease-out-soft).
  "transition-[background-color,border-color,color,transform,opacity] " +
  "active:scale-[0.97] disabled:pointer-events-none disabled:active:scale-100";

const VARIANTS: Record<ButtonVariant, string> = {
  primary: "bg-accent text-on-accent hover:bg-accent-hover disabled:bg-raised disabled:text-subtle",
  inverse: "bg-fg text-canvas hover:bg-fg/85 disabled:bg-raised disabled:text-subtle",
  secondary:
    "border border-line-strong bg-raised/40 text-fg hover:border-fg/30 hover:bg-raised disabled:opacity-50",
  ghost: "text-muted hover:bg-raised hover:text-fg disabled:opacity-50",
  danger: "text-danger hover:bg-danger/10 disabled:opacity-50",
};

const SIZES: Record<ButtonSize, string> = {
  sm: "h-8 px-3 text-ui",
  md: "h-9 px-4 text-body",
  lg: "h-11 px-5 text-[15px]", // hors échelle : à 16px, « Créer un compte gratuit » déborde des offres à 1024px
};

export function button(variant: ButtonVariant, size: ButtonSize = "md", extra = ""): string {
  return `${BASE} ${VARIANTS[variant]} ${SIZES[size]} ${extra}`.trim();
}

/** Bouton carré ne contenant qu'une icône (fermer, réduire, retirer…). */
export function iconButton(size: "sm" | "md" = "md", extra = ""): string {
  const dim = size === "sm" ? "h-7 w-7" : "h-9 w-9";
  return `grid ${dim} shrink-0 place-items-center rounded-control text-muted transition-[color,background-color,opacity] not-disabled:hover:bg-raised not-disabled:hover:text-fg disabled:opacity-40 ${extra}`.trim();
}

/** Libellé de champ ou de groupe : petit, discret, sans majuscules. */
export const fieldLabel = "text-ui font-medium text-muted";
