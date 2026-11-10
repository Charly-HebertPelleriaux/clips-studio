/** Noms affichés des compositions et des natures de vidéo. */
import type { CompositionMode, ContentKind } from "../edit-plan";

export const MODE_LABELS: Record<CompositionMode, { label: string; hint: string }> = {
  full: { label: "Plein écran", hint: "Cadre 9:16 qui suit le sujet" },
  square: { label: "Carré flouté", hint: "Zone carrée nette sur fond flouté" },
  fit: { label: "Image entière", hint: "Toute l'image, à pleine largeur, sur fond flouté" },
  split: { label: "Écran partagé", hint: "Webcam en haut, écran en bas" },
};

export const KIND_LABELS: Record<ContentKind, string> = {
  vertical: "Vidéo verticale",
  "live-webcam": "Live avec webcam",
  screen: "Écran ou jeu sans webcam",
  podcast: "Podcast à plusieurs",
  interview: "Interview, face caméra",
  classic: "Vidéo classique",
};
