/**
 * « Améliorer la voix » : règles du clip (réglage, diagnostic gardé avec lui) et accord avec le
 * volume harmonisé. Le calcul lui-même est dans lib/audio/denoise.ts ; la lecture du son et le
 * cache dans lib/audio/voice-audio.ts. Fonctions pures (tests/voice.test.ts).
 *
 * - Désactivé par défaut : rien n'est lu ni calculé tant que l'utilisateur ne l'a pas demandé.
 * - Traitement appliqué UNE seule fois par export : le son traité du clip est calculé une fois
 *   (et gardé en mémoire), puis chaque morceau du son exporté est REMPLACÉ par sa version traitée
 *   (jamais retraité). Un clip exporté deux fois avec les mêmes réglages réutilise le même calcul.
 * - Volume harmonisé : il se règle sur le son APRÈS débruitage. Le bruit de fond ayant baissé,
 *   le gain peut monter davantage sans le rendre gênant ; la voix, elle, ne change presque pas.
 */
import { activeLevel, planGain, type GainPlan, type LevelMeasure } from "./level";
import { VOICE_ENGINE, type DenoiseReport, type VoiceStrength } from "./denoise";

export { VOICE_ENGINE, type DenoiseReport, type VoiceStrength };

/** Intensité par défaut (la plus prudente des deux qui retirent vraiment le bruit). */
export const VOICE_DEFAULT_STRENGTH: VoiceStrength = "normal";

/** Diagnostic du son d'un clip, gardé avec lui (quelques nombres). */
export interface VoiceMeasure {
  /** Version du calcul (VOICE_ENGINE). */
  engine: number;
  /** Bornes traitées (secondes de la source). */
  range: [number, number];
  /** Intensité utilisée. */
  strength: VoiceStrength;
  report: DenoiseReport;
}

/** Réglage enregistré avec le clip. */
export interface ClipVoice {
  /** Débruitage de la voix à l'export (et dans la comparaison avant / après). */
  enabled: boolean;
  /** Absente : VOICE_DEFAULT_STRENGTH. */
  strength?: VoiceStrength;
  /** Diagnostic ; absent : pas encore fait. */
  measure?: VoiceMeasure;
}

type WithVoice = { start: number; end: number; voice?: ClipVoice };

export const voiceEnabled = (clip: { voice?: ClipVoice }) => Boolean(clip.voice?.enabled);
export const voiceStrength = (clip: { voice?: ClipVoice }): VoiceStrength => clip.voice?.strength ?? VOICE_DEFAULT_STRENGTH;

/** Le diagnostic correspond-il aux réglages et aux bornes actuels du clip ? */
export function voiceMeasureCurrent(clip: WithVoice): boolean {
  const m = clip.voice?.measure;
  if (!m || m.engine !== VOICE_ENGINE || m.strength !== voiceStrength(clip)) return false;
  return Math.abs(m.range[0] - clip.start) <= 0.02 && Math.abs(m.range[1] - clip.end) <= 0.02;
}

/** Diagnostic à (re)faire ? (activé, et jamais fait, ancienne version, bornes ou intensité changées) */
export const needsVoiceMeasure = (clip: WithVoice) => voiceEnabled(clip) && !voiceMeasureCurrent(clip);

/** Diagnostic en vigueur (activé et à jour), sinon null. */
export const activeVoice = (clip: WithVoice): VoiceMeasure | null => (voiceEnabled(clip) && voiceMeasureCurrent(clip) ? clip.voice!.measure! : null);

/**
 * Mesure du volume telle qu'elle sera APRÈS débruitage : bruit de fond plus bas (de la baisse
 * obtenue) et voix presque inchangée. Les crêtes sont gardées telles quelles (prudence : le
 * limiteur reste réglé sur le son d'origine, qui a les crêtes les plus hautes).
 */
export function levelAfterVoice(measure: LevelMeasure, report: DenoiseReport): LevelMeasure {
  if (measure.lufs === null) return measure;
  const change = Math.max(-3, Math.min(1, report.speechChange));
  const reduction = Math.max(0, Math.min(20, report.reduction));
  return {
    ...measure,
    lufs: Math.round((measure.lufs + change) * 10) / 10,
    noise: Math.round((measure.noise - reduction) * 10) / 10,
  };
}

/**
 * Volume harmonisé effectivement appliqué au clip : celui de lib/audio/level.ts, réglé sur le son
 * débruité si « Améliorer la voix » est actif et diagnostiqué. Même calcul à l'export, dans
 * l'aperçu du studio et dans le panneau (le gain affiché est celui appliqué).
 */
export function effectiveLevel(clip: WithVoice & Parameters<typeof activeLevel>[0]): { measure: LevelMeasure; plan: GainPlan } | null {
  const level = activeLevel(clip);
  const voice = activeVoice(clip);
  if (!level || !voice) return level;
  const measure = levelAfterVoice(level.measure, voice.report);
  const plan = planGain(measure);
  return plan.limitedBy === "quiet" ? null : { measure, plan };
}

/** Appréciation simple du son, pour l'interface. */
export type VoiceVerdict = "no-speech" | "clean" | "light" | "noisy" | "very-noisy";

export function voiceVerdict(report: DenoiseReport): VoiceVerdict {
  if (report.snr === null) return "no-speech";
  // Un bruit sous -62 dBFS ne s'entend pas sur un téléphone, quel que soit le rapport voix / bruit.
  const kinds = report.kinds.filter((k) => k !== "steady" && k !== "hiss");
  if ((report.snr >= 35 || report.noise < -62) && kinds.length === 0) return "clean";
  if (report.snr >= 22) return "light";
  if (report.snr >= 10) return "noisy";
  return "very-noisy";
}
