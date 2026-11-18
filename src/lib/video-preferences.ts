/**
 * Réglages de montage propres à UNE vidéo (fenêtre Préférences, onglet « Cette vidéo »), sans
 * toucher aux préférences générales du compte.
 *
 * Avant l'analyse, ils accompagnent le fichier importé (comme la consigne, lib/ai/focus.ts) ; à
 * l'ouverture du projet, ils passent au projet (state/project.tsx, champ `prefsOverride`), qui les
 * garde dans l'historique et dans le compte (table projects). Seuls les réglages qui diffèrent sont
 * gardés.
 */
import { cleanEditing, type EditingOverride } from "./preferences";

const byFile = new WeakMap<File, EditingOverride>();

export function setFileOverride(file: File, override: EditingOverride | null): void {
  const clean = cleanEditing(override, { overrideOnly: true });
  if (Object.keys(clean).length) byFile.set(file, clean);
  else byFile.delete(file);
}

export function fileOverride(file: File | null | undefined): EditingOverride | null {
  return (file && byFile.get(file)) || null;
}

/**
 * Réglage changé pour cette vidéo : gardé seulement s'il diffère de la préférence générale
 * (sinon retiré : la vidéo suit de nouveau les préférences générales pour ce réglage).
 */
export function changeOverride<K extends keyof EditingOverride>(
  override: EditingOverride | null,
  key: K,
  value: EditingOverride[K],
  general: EditingOverride[K],
): EditingOverride | null {
  const next: EditingOverride = { ...(override ?? {}) };
  // Listes (styles exclus) comparées par leur contenu.
  const same = Array.isArray(value) && Array.isArray(general) ? JSON.stringify([...value].sort()) === JSON.stringify([...general].sort()) : value === general;
  if (same) delete next[key];
  else next[key] = value;
  const clean = cleanEditing(next, { overrideOnly: true });
  return Object.keys(clean).length ? clean : null;
}
