/**
 * Barre de progression commune (export, transcription, cadrage…).
 * Le remplissage est étiré avec transform (scaleX), animé par la carte graphique : contrairement
 * à une largeur animée, il ne recalcule pas la mise en page à chaque image.
 */
export default function ProgressBar({
  value,
  pulse = false,
  className = "",
}: {
  /** 0 à 1. */
  value: number;
  /** Attente sans pourcentage connu (préparation). */
  pulse?: boolean;
  className?: string;
}) {
  const scale = Math.min(1, Math.max(0, value));
  return (
    <div className={`h-1 overflow-hidden rounded-full bg-raised ${className}`}>
      <div
        className={`h-full origin-left rounded-full bg-accent transition-transform duration-300 ${pulse ? "animate-pulse" : ""}`}
        style={{ transform: `scaleX(${scale})` }}
      />
    </div>
  );
}
