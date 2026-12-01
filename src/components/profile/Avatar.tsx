/**
 * Avatar du compte : la photo si elle existe, sinon l'initiale sur la couleur du profil.
 * Même dessin dans le menu du compte et sur la page Profil.
 */
import { accentColor } from "@/lib/profile";

export default function Avatar({
  url,
  initial,
  accent,
  className = "h-7 w-7 text-caption",
  ring = false,
}: {
  url: string | null;
  initial: string;
  accent: string | null | undefined;
  /** Taille et corps de l'initiale (classes Tailwind). */
  className?: string;
  /** Liseré de la couleur du profil autour de la photo (page Profil). */
  ring?: boolean;
}) {
  const color = accentColor(accent);
  return (
    <span
      aria-hidden="true"
      className={`relative grid shrink-0 place-items-center overflow-hidden rounded-full font-semibold uppercase text-on-accent ${className}`}
      style={{
        background: url ? "var(--raised)" : color,
        boxShadow: ring ? `0 0 0 2px var(--canvas), 0 0 0 4px ${color}` : undefined,
      }}
    >
      {url ? (
        // Photo déjà réduite à 256 × 256 (lien local « blob: ») : pas besoin de next/image.
        // eslint-disable-next-line @next/next/no-img-element
        <img src={url} alt="" className="h-full w-full object-cover" draggable={false} />
      ) : (
        initial
      )}
    </span>
  );
}
