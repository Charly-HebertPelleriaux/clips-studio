/**
 * Pictogrammes des distinctions, dessinés comme les icônes du site (trait de 1,8, couleur du texte).
 * Un clin d'œil au métier de l'image pour chacune.
 */
import type { BadgeId } from "@/lib/profile";

const PATHS: Record<BadgeId, string[]> = {
  // Clap de cinéma.
  premier_clap: ["M4 10h16v9a1.5 1.5 0 0 1-1.5 1.5h-13A1.5 1.5 0 0 1 4 19z", "m4 10-.6-3.4 15.3-2.7.6 3.4L4 10z", "m8.6 6.2 2.3 3.1M13.5 5.4l2.3 3.1"],
  // Pellicule enroulée.
  habitue: ["M12 3.5a8.5 8.5 0 1 0 0 17h8", "M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z", "M12 5.5v.01M12 18.5v.01M5.5 12h.01M18.5 12h.01"],
  // Pierre précieuse.
  pepites: ["M6.5 4.5h11l3 4.5-8.5 11-8.5-11z", "M3.5 9h17M9.5 4.5 12 9l2.5-4.5M12 9v11"],
  // Éclair.
  machine: ["M13 3 5 13.5h6L10 21l8.5-11h-6L13 3z"],
  // Route qui serpente vers l'horizon.
  marathon: ["M5 20.5c2-4 9-3 9-7.5S7 9 9.5 5.5", "M15 20.5c1-2.5 6-3 5-7", "M14.5 3.5l1.5 2 2-1.5"],
  // Porte-voix du réalisateur.
  directeur: ["M4 10v4h3l8 4.5v-13L7 10H4z", "M18 9.5a3.5 3.5 0 0 1 0 5"],
  // Boussole.
  explorateur: ["M12 3.5a8.5 8.5 0 1 0 0 17 8.5 8.5 0 0 0 0-17z", "m15.5 8.5-2 5-5 2 2-5z"],
  // Flamme.
  lancee: ["M12 20.5c3.6 0 6-2.5 6-5.8 0-3.7-3-5.6-3.6-9.2-2.2 1.4-3.4 3.3-3.6 5.3-.9-.7-1.5-1.7-1.7-2.8C7.4 9.6 6 11.7 6 14.7c0 3.3 2.4 5.8 6 5.8z"],
  // Calendrier coché.
  regulier: ["M5 6.5h14v13H5z", "M5 10.5h14M9 4v4M15 4v4", "m9.5 15 1.8 1.8 3.4-3.6"],
  // Étoile.
  fidele: ["m12 4 2.4 5 5.4.6-4 3.7 1.1 5.4L12 16l-4.9 2.7 1.1-5.4-4-3.7 5.4-.6z"],
};

export default function BadgeGlyph({ id, className = "h-5 w-5" }: { id: BadgeId; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {PATHS[id].map((d) => (
        <path key={d} d={d} />
      ))}
    </svg>
  );
}
