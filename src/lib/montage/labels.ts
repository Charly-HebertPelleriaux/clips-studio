/** Noms affichés des compositions et des natures de vidéo (dans la langue choisie : i18n/). */
import { section } from "../../i18n";
import type { CompositionMode, ContentKind, LiveSceneKind } from "../edit-plan";

export const MODE_LABELS: Record<CompositionMode, { label: string; hint: string }> = section("modeLabels");

export const KIND_LABELS: Record<ContentKind, string> = section("kindLabels");

/** Scènes d'un live (timeline du studio). */
export const SCENE_LABELS: Record<LiveSceneKind, { label: string; short: string }> = section("sceneLabels");
