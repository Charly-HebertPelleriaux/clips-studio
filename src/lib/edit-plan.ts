import type { ClipEnhance } from "./enhance/analyze";
import type { ClipLevel } from "./audio/level";
import type { ClipVoice } from "./audio/voice";
import { section, t } from "../i18n";
/**
 * Le « plan de montage » : le contrat entre la décision et l'exécution.
 *
 * Aujourd'hui c'est l'utilisateur qui le remplit à la main dans le studio.
 * Demain l'IA produira exactement ce même format, et le moteur vidéo
 * (navigateur, puis serveur de rendu) l'exécutera sans savoir qui l'a écrit.
 */

export type AspectRatio = "9:16" | "1:1" | "16:9";
export type Resolution = "720p" | "1080p";

/** Formats d'image (descriptions dans la langue choisie : i18n, section « aspects »). */
export const ASPECT_RATIOS: Record<AspectRatio, { w: number; h: number; label: string; hint: string }> = section("aspects");

/** Résolution de tous les exports : 1080p (Full HD), sans choix dans l'interface. */
export const EXPORT_RESOLUTION: Resolution = "1080p";

/**
 * Nom des fichiers exportés d'un clip, sans extension : « video_clip2_9x16_1080p ».
 * La vidéo (.mp4) et ses sous-titres (.srt) portent le même nom : les lecteurs (VLC…) chargent
 * alors les sous-titres tout seuls.
 */
export function clipFileStem(sourceName: string, clipNumber: number, aspect: AspectRatio, resolution: Resolution = EXPORT_RESOLUTION): string {
  const base = sourceName.replace(/\.[^.]+$/, "").replace(/[^\w-]+/g, "_").slice(0, 40) || "video";
  const ratio = ASPECT_RATIOS[aspect].label.replace(":", "x");
  return `${base}_clip${clipNumber}_${ratio}_${resolution}`;
}

/** Format de sortie réel d'un clip : 9:16 dès qu'il a un montage automatique. */
export const outputAspect = (clip: Pick<Clip, "aspect" | "composition">): AspectRatio => (clip.composition?.segments.length ? "9:16" : clip.aspect);

/** Durée minimale d'un extrait, en secondes. */
export const MIN_CLIP_SECONDS = 1;
/**
 * Durée des clips proposés, imposée par l'application (décision du 12 novembre 2026) : on ne
 * choisit plus la durée, chaque moment détecté est ramené entre 15 et 45 secondes
 * (`fitClipBounds`, lib/journey.ts).
 */
export const CLIP_SECONDS = { min: 15, max: 45 } as const;

/**
 * Durée des clips choisie dans les Préférences › IA (obligatoire : les passages sont ramenés à ces
 * bornes par fitMoments) : automatique (15–45 s, comme avant), courts, longs, très longs.
 */
export const CLIP_LENGTHS = {
  auto: CLIP_SECONDS,
  short: { min: 15, max: 30 },
  long: { min: 30, max: 45 },
  xlong: { min: 45, max: 90 },
} as const satisfies Record<string, { min: number; max: number }>;
export type ClipLength = keyof typeof CLIP_LENGTHS;

/*
 * Convention : tous les instants du plan (extraits, points de cadrage, sous-titres)
 * sont en secondes depuis le début de la vidéo source. Ainsi la transcription et le suivi
 * des visages (phase 4) pourront écrire directement dans le plan, quel que soit l'extrait.
 */

/** Position du cadre à un instant donné ; le cadre glisse en douceur d'un point à l'autre. */
export interface FramingKeyframe {
  /** Instant, en secondes depuis le début de la vidéo source. */
  t: number;
  x: number;
  y: number;
}

export interface Framing {
  /** Pour l'instant le cadrage est réglé à la main ; "face" arrivera avec l'IA. */
  mode: "manual";
  /** Position horizontale de la zone gardée : 0 = à gauche, 1 = à droite. */
  x: number;
  /** Position verticale de la zone gardée : 0 = en haut, 1 = en bas. */
  y: number;
  /** Cadrage animé : s'il y a des points, ils remplacent x et y. */
  keyframes?: FramingKeyframe[];
}

/** Texte d'accroche affiché sur le clip. */
export interface Hook {
  text: string;
  /**
   * Position choisie à la souris dans l'aperçu : centre du bloc, en fractions de la largeur et de
   * la hauteur de l'image exportée. Absente = position automatique : sur la jonction webcam /
   * écran en écran partagé, en haut sinon. (Les anciens projets ont aussi un champ « position »
   * « en haut » / « au centre » : il n'est plus lu.)
   */
  place?: { x: number; y: number };
  /**
   * Accroches proposées par l'IA pour ce passage (de la meilleure à la moins bonne), pour en
   * changer d'un clic dans l'éditeur.
   */
  ideas?: string[];
  /** Durée d'affichage depuis le début du clip, en secondes ; null = tout le clip. */
  duration: number | null;
}

export interface SubtitleWord {
  start: number;
  end: number;
  text: string;
}

export interface SubtitleCue {
  start: number;
  end: number;
  text: string;
  /** Minutage mot à mot (styles karaoké et viral) ; facultatif. */
  words?: SubtitleWord[];
}

/**
 * Style des sous-titres :
 * - classic : la phrase, sobre ;
 * - karaoke : 3 mots au plus, le mot prononcé dans une pastille de couleur (avec un compte) ;
 * - viral : mot par mot, animé, mots colorés selon leur sens et émojis au-dessus des mots forts
 *   (avec un compte, lib/video/viral.ts).
 */
export type SubtitleStyle = "classic" | "karaoke" | "viral";

/** Couleur par défaut du mot prononcé en karaoké : l'orange de la marque. */
export const KARAOKE_DEFAULT_COLOR = "#ff5a36";

/** Couleur choisie lisible (« #rrggbb ») ; sinon null. */
export function validHexColor(value: unknown): string | null {
  return typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : null;
}

export interface Subtitles {
  style: SubtitleStyle;
  cues: SubtitleCue[];
  /**
   * Karaoké : couleur de la pastille du mot prononcé (« #rrggbb »), choisie par l'utilisateur.
   * Absente = orange de la marque (`KARAOKE_DEFAULT_COLOR`). Gardée si l'on change de style.
   */
  highlight?: string;
  /**
   * Position choisie à la souris dans l'aperçu : centre du bloc, en fractions de la largeur et
   * de la hauteur de l'image exportée. Absente = position habituelle (centrés, aux 7/10 de la
   * hauteur ; 8/10 en paysage).
   */
  place?: { x: number; y: number };
}

/**
 * Montage automatique : composition de l'image 9:16, qui peut changer au fil du clip.
 * - full : plein écran, cadre 9:16 qui suit le sujet ;
 * - square : zone carrée de la source, centrée, sur un fond flouté tiré de la vidéo ;
 * - fit : image source entière, à pleine largeur, sur fond flouté (tout reste visible) ;
 * - split : « Gameplay » : webcam en haut (un tiers), jeu en bas (deux tiers) ;
 * - screen : « Screen Share » : le streamer en haut (bande plus haute qu'en Gameplay), l'écran
 *   montré (présentation, logiciel) en bas ;
 * - duo : deux personnes, l'une au-dessus de l'autre ;
 * - trio : une personne en haut, deux côte à côte en bas ;
 * - quad : quatre personnes, deux par deux.
 */
export type CompositionMode = "full" | "square" | "fit" | "split" | "screen" | "duo" | "trio" | "quad";

/** Compositions qui montrent la webcam et l'écran (une webcam repérée est nécessaire). */
export const isCamMode = (mode: CompositionMode): mode is "split" | "screen" => mode === "split" || mode === "screen";

/**
 * Personne repérée dans un plan (suivie d'une image à l'autre) : son visage, en fractions de
 * l'image (position médiane sur le plan), et la part du plan où elle est visible.
 */
export interface PlanPerson {
  cx: number;
  cy: number;
  w: number;
  h: number;
  /** Part du plan où la personne est repérée (0 à 1). */
  presence: number;
  /** Part du plan où elle parle (0 à 1), si la parole a été mesurée. */
  speaking?: number;
}

/** Compositions qui montrent plusieurs personnes, une zone chacune (nombre de personnes). */
export const PEOPLE_MODES = { duo: 2, trio: 3, quad: 4 } as const satisfies Partial<Record<CompositionMode, number>>;
export const isPeopleMode = (mode: CompositionMode): mode is keyof typeof PEOPLE_MODES => mode in PEOPLE_MODES;

/** Zone de la source, en fractions de sa largeur et de sa hauteur (0 à 1). */
export interface Rect {
  x: number;
  y: number;
  w: number;
  h: number;
}

/**
 * Scène d'un live avec webcam : webcam incrustée visible (`overlay`), écran seul sans webcam
 * (`screen`), streamer en plein écran (`camera`). Voir analyze (montage/analyze.ts), étape 1.
 */
export type LiveSceneKind = "overlay" | "screen" | "camera";

export interface CompositionSegment {
  /** Instants, en secondes depuis le début de la vidéo source. */
  start: number;
  end: number;
  mode: CompositionMode;
  /** Zone principale : cadre (plein écran, carré) ou écran (bas de l'écran partagé). */
  main: Rect;
  /** Écran partagé : zone de la webcam, montrée en haut. */
  cam?: Rect;
  /**
   * Duo, trio, quad : la zone de la source montrée pour chaque personne, dans l'ordre des cases
   * (de gauche à droite dans la source ; en haut puis en bas à l'écran).
   */
  people?: Rect[];
  /**
   * Personnes repérées dans ce plan, de la plus importante à la moins importante (au plus 4) :
   * elles disent quels cadrages à plusieurs personnes sont possibles (studio) et les permettent.
   */
  persons?: PlanPerson[];
  /** Écran partagé (split, screen) : part de la hauteur donnée à la webcam. */
  camShare?: number;
  /** Plein écran ou carré : centre du cadre au fil du temps (suivi du sujet). */
  track?: { t: number; x: number; y: number }[];
  /** Pourquoi cette composition (affiché dans l'éditeur). */
  reason: string;
  /** Écran partagé : bas du visage du streamer dans la zone montrée en haut (0 à 1), pour l'accroche. */
  camFaceBottom?: number;
  /**
   * Live avec webcam : ce que montre la scène de ce plan. Depuis le moteur 12, un plan = une scène
   * (montage intelligent en deux étapes : découpage en scènes, puis cadrage de chaque scène).
   */
  scene?: LiveSceneKind;
  /**
   * Le plan commence sur une coupure de l'image (changement de scène) : le cadrage change net, pile
   * sur la coupure, sans fondu.
   */
  cut?: boolean;
}

/** Nature de la vidéo, déduite de l'analyse. */
export type ContentKind = "vertical" | "live-webcam" | "screen" | "podcast" | "interview" | "classic";

/**
 * Découpage de l'extrait (diviseur de scènes, moteurs 1 et 2 : lib/montage/shots.ts et
 * narrative.ts) : les PLANS, dans l'ordre et sans trou, chacun marqué s'il commence une SCÈNE
 * narrative. Les scènes en découlent (lib/montage/structure.ts) : chaque plan appartient à une
 * scène, une scène contient un ou plusieurs plans.
 */
export type ShotTransition = "cut" | "fade-black" | "fade-white" | "fade" | "dissolve" | "wipe";
export type SceneReason = "start" | "place" | "fade" | "manual";
export type SceneSensitivity = "low" | "balanced" | "high";

export interface StructureShot {
  /** Instants, en secondes de la vidéo source (la fin = le début du plan suivant). */
  start: number;
  end: number;
  /** Comment ce plan commence (absent pour le premier plan de l'extrait). */
  transition?: ShotTransition;
  /** Transition progressive : son début et sa fin (le plan commence à son milieu). */
  transitionStart?: number;
  transitionEnd?: number;
  /** Confiance dans le début de ce plan (0 à 1). */
  confidence: number;
  /** Ce plan commence une scène narrative (toujours vrai pour le premier). */
  scene?: { reason: SceneReason; confidence: number };
  /** Début de plan placé ou déplacé à la main. */
  manual?: boolean;
  /** Coupure ajoutée à la main (pas trouvée par l'analyse). */
  added?: boolean;
  /**
   * Transitions retirées à la main : au début de ce plan et pendant lui, le cadrage change net
   * (pas de glissement d'une disposition à l'autre).
   */
  noTransition?: boolean;
}

export interface SceneStructure {
  version: 1;
  /** Version du moteur qui l'a calculée (MONTAGE_ENGINE). */
  engine: number;
  sensitivity: SceneSensitivity;
  /** Fréquence d'images mesurée (déplacer une coupure d'une image). */
  fps?: number;
  shots: StructureShot[];
  /** Corrigé à la main : jamais remplacé par une nouvelle analyse sans confirmation. */
  edited: boolean;
  /** Découpage automatique d'origine (pour le rétablir après des corrections). */
  auto?: StructureShot[];
}

export interface Composition {
  version: 1;
  kind: ContentKind;
  segments: CompositionSegment[];
  /** Plans et scènes de l'extrait (moteur 13 et suivants). */
  structure?: SceneStructure;
  /** Calculée par le moteur (true) ou modifiée à la main dans l'éditeur (false). */
  auto: boolean;
  /** Version du moteur qui l'a calculée (MONTAGE_ENGINE) ; absente avant la version 8. */
  engine?: number;
  /**
   * Webcam repérée (zone montrée en haut de l'écran partagé), même si le moteur n'a pas choisi
   * l'écran partagé : permet de l'activer à la main.
   */
  cam?: Rect;
  /**
   * Bas du visage du streamer dans cette zone (0 = haut de la zone, 1 = bas), au plus bas
   * pendant le clip : l'accroche est placée en dessous.
   */
  camFaceBottom?: number;
  /**
   * Webcam entière repérée (moteur 17) : chaque disposition (Gameplay, Screen Share) en montre la
   * partie à son format, sans jamais déborder sur l'écran.
   */
  webcam?: Rect;
  /**
   * Zoom sur les temps forts (montage/punch.ts), en plein écran : instants calculés pour les bornes
   * `start`–`end` du clip (recalculés quand elles changent). Absent : pas de zoom.
   */
  punch?: { start: number; end: number; times: number[] };
  /**
   * Image utile de la source quand elle porte des bandes noires incrustées (montage/letterbox.ts) :
   * chaque cadre reste dedans. Absente : toute l'image.
   */
  picture?: Rect;
}

export interface Clip {
  id: string;
  /** Début, en secondes depuis le début de la vidéo source. */
  start: number;
  /** Fin, en secondes. */
  end: number;
  /** Toujours 9:16 pour les nouveaux clips (format de sortie unique). */
  aspect: AspectRatio;
  framing: Framing;
  hook?: Hook;
  /** Rempli par la transcription (phase 4). */
  subtitles?: Subtitles;
  /**
   * Montage automatique. Absent : pas encore calculé (il le sera automatiquement) ;
   * null : l'utilisateur a choisi le recadrage simple.
   */
  composition?: Composition | null;
  /**
   * Suppression des hésitations et des silences (lib/tighten.ts). Absente : pas de coupe
   * (anciens clips, ou pas de transcription) ; elle peut être activée dans le studio.
   */
  tighten?: Tighten;
  /**
   * Amélioration de la qualité à l'export (lib/enhance). Absente : désactivée (réglage par défaut :
   * rien de coûteux n'est lancé sans que l'utilisateur l'ait demandé).
   */
  enhance?: ClipEnhance;
  /**
   * Volume harmonisé (lib/audio/level.ts) : réglage et mesure du son du clip. Absent (anciens
   * clips) : réglage par défaut (NORMALIZE_DEFAULT), mesure faite automatiquement.
   */
  level?: ClipLevel;
  /**
   * Améliorer la voix (lib/audio/voice.ts) : débruitage prudent du son à l'export. Absent :
   * désactivé (Préférences › Audio, « Réduire les bruits parasites », désactivé par défaut).
   */
  voice?: ClipVoice;
  /**
   * B-Roll automatiques (offres Pro et Ultra, lib/broll) : vidéos d'illustration Pixabay posées sur
   * quelques passages du clip. Absent : non demandés (option désactivée à la création du clip).
   */
  broll?: ClipBroll;
}

/** Fichier d'une vidéo d'illustration (adresse https de Pixabay, dimensions en pixels). */
export interface BrollRendition {
  url: string;
  width: number;
  height: number;
}

/** Vidéo d'illustration trouvée dans la banque (Pixabay), avec son crédit. */
export interface BrollMedia {
  provider: "pixabay";
  id: string;
  /** Page de la vidéo sur Pixabay (crédit, lien). */
  page: string;
  author: string;
  authorUrl: string | null;
  /** Durée, en secondes. */
  duration: number;
  /** Vignette (image fixe). */
  thumb: string;
  /** Fichier léger : aperçu dans le studio. */
  preview: BrollRendition;
  /** Fichier HD : téléchargé seulement à l'export. */
  hd: BrollRendition;
}

/** Passage illustré : instants (secondes de la vidéo source), mots-clés, vidéo choisie et autres propositions. */
export interface BrollSlot {
  id: string;
  start: number;
  end: number;
  /** Mots-clés (anglais) de la recherche. */
  query: string;
  /** Pourquoi cette image aide (affiché dans le studio). */
  why: string;
  /** Vidéo montrée ; null : aucune vidéo convenable trouvée (rien n'est montré). */
  choice: BrollMedia | null;
  /** Autres vidéos trouvées pour ce passage (pour en changer dans le studio). */
  alternatives: BrollMedia[];
  /**
   * Montage intelligent de la vidéo montrée (useAutoBroll) : cadrage 9:16 de chaque plan, instants
   * en secondes depuis le début de cette vidéo. Valable seulement si `media` est l'id de `choice`.
   */
  framing?: { media: string; composition: Composition };
}

export interface ClipBroll {
  /** pending : à calculer ; ready : calculés (éventuellement aucun passage) ; failed : échec (message). */
  status: "pending" | "ready" | "failed";
  slots: BrollSlot[];
  message?: string;
}

/** Passage retiré du clip, en secondes de la vidéo source. */
export interface Cut {
  start: number;
  end: number;
  /** Hésitation (« euh », répétition, faux départ…), morceau de pause, ou prise ratée (Retake). */
  kind: "filler" | "silence" | "retake";
  /**
   * Durée du fondu enchaîné du son au raccord (secondes), choisie par le contrôle qualité
   * (lib/speech/quality.ts). Absente : 25 ms.
   */
  fade?: number;
  /**
   * Ressemblance des deux sons superposés au raccord (-0,5 à 1) : règle la forme du fondu
   * (lib/speech/junction.ts). Absente : 0 (deux ambiances indépendantes).
   */
  corr?: number;
}

/**
 * Intensité du nettoyage : léger (seules les très longues pauses sont raccourcies), équilibré
 * (naturel avant tout), intensif (rythme plus serré, jamais de mots collés).
 */
export type TightenMode = "light" | "balanced" | "strong";

export interface TightenSettings {
  mode: TightenMode;
  /** Garder les respirations (entières). */
  breaths: boolean;
  /** Garder les pauses expressives plus longues (phrase en suspens, effet avant une chute…). */
  expressive: boolean;
  /** Hésitations : les garder, retirer les évidentes (« euh », « je je »), ou toutes. */
  hesitations: "keep" | "clear" | "all";
  /**
   * Repérer les prises ratées (phrase recommencée, erreur corrigée, mots répétés sans le vouloir) :
   * les certaines sont coupées, les autres seulement proposées ; chacune s'annule dans le studio.
   * Absent (anciens clips) : oui.
   */
  retakes?: boolean;
}

/**
 * Prise ratée repérée dans un clip (lib/speech/retakes.ts, vérifiée par le son dans plan.ts) :
 * la tentative ratée et ce qui la sépare de la reprise forment une coupe, appliquée ou non.
 */
export interface Retake {
  /** Clé stable (instants des mots de la transcription) : le choix de l'utilisateur suit d'un calcul à l'autre. */
  id: string;
  /** Phrase recommencée, erreur de diction corrigée, mots répétés, phrase abandonnée. */
  kind: "restart" | "correction" | "repeat" | "abandoned";
  /** Passage retiré si la coupe est appliquée (bords dans le calme, raccord écouté). */
  cut: Cut;
  /** Situation certaine : coupée sans rien demander (annulable) ; sinon seulement proposée. */
  auto: boolean;
  /** 0 à 1 : certitude qu'il s'agit d'une prise ratée. */
  confidence: number;
  /** Texte de la tentative retirée, et début de la reprise gardée (affichage). */
  removed: string;
  kept: string;
}

export interface Tighten {
  /** Activée par défaut ; désactivable dans le studio si le résultat ne convient pas. */
  enabled: boolean;
  /** Passages retirés, triés, sans chevauchement, à l'intérieur du clip. */
  cuts: Cut[];
  /** Réglages utilisés (absents : réglages par défaut). */
  settings?: TightenSettings;
  /**
   * Version de l'algorithme qui a calculé les coupes (TIGHTEN_ENGINE, lib/tighten.ts). Absente :
   * première version (d'après le texte seul) : les coupes sont recalculées.
   */
  engine?: number;
  /**
   * Sur quoi reposent les coupes : le son du clip (vérifiées) ou, si le son n'a pas pu être lu,
   * la transcription seule (repli prudent). Absent : calcul pas encore fait (aucune coupe appliquée).
   */
  basis?: "audio" | "text";
  /** Bornes du clip lors du calcul : si elles changent, les coupes sont recalculées. */
  range?: [number, number];
  /** Prises ratées repérées (moteur 3) : coupes proposées, en plus de `cuts`. */
  retakes?: Retake[];
  /**
   * Choix de l'utilisateur pour chaque prise ratée (clé `Retake.id`) : true = couper, false =
   * garder. Gardés quand les coupes sont recalculées. Absent : choix automatique (`Retake.auto`).
   */
  retakeChoices?: Record<string, boolean>;
}

export const HOOK_MAX_LENGTH = 120;
/** Écart sous lequel deux points de cadrage sont considérés comme au même instant. */
export const KEYFRAME_SNAP_SECONDS = 0.2;

export interface EditPlan {
  version: 1;
  sourceName: string;
  sourceDuration: number;
  clips: Clip[];
}

export function createClip(
  start: number,
  end: number,
  aspect: AspectRatio = "9:16",
): Clip {
  return {
    id: newId(),
    start,
    end,
    aspect,
    framing: { mode: "manual", x: 0.5, y: 0.5 },
  };
}

/**
 * Vérifie qu'un extrait est exécutable sur une vidéo de durée `duration`.
 * Renvoie la liste des problèmes en français (vide = tout va bien).
 */
export function validateClip(clip: Clip, duration: number): string[] {
  const errors: string[] = [];
  if (!Number.isFinite(clip.start) || !Number.isFinite(clip.end)) {
    errors.push(t.errors.clipNumbers);
    return errors;
  }
  if (clip.start < 0) errors.push(t.errors.clipNegative);
  if (clip.end > duration + 0.001)
    errors.push(t.errors.clipPastEnd);
  if (clip.end - clip.start < MIN_CLIP_SECONDS)
    errors.push(t.errors.clipTooShort(MIN_CLIP_SECONDS));
  if (!(clip.aspect in ASPECT_RATIOS)) errors.push(t.errors.unknownAspect);
  const positions = [clip.framing, ...(clip.framing.keyframes ?? [])].flatMap((p) => [p.x, p.y]);
  if (positions.some((v) => !(v >= 0 && v <= 1))) {
    errors.push(t.errors.clipFraming);
  }
  if (clip.hook && clip.hook.text.length > HOOK_MAX_LENGTH) {
    errors.push(t.errors.hookTooLong(HOOK_MAX_LENGTH));
  }
  const inside = (p: { x: number; y: number } | undefined) => !p || (p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1);
  if (!inside(clip.hook?.place)) errors.push(t.errors.hookPlace);
  if (!inside(clip.subtitles?.place)) errors.push(t.errors.subtitlesPlace);
  return errors;
}

/** Courbe douce (accélère puis ralentit) entre deux points de cadrage. */
function easeInOut(p: number): number {
  return p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
}

/** Position du cadre à l'instant `t` (secondes depuis le début de la source). */
export function framingAt(framing: Framing, t: number): { x: number; y: number } {
  const keys = framing.keyframes;
  if (!keys || keys.length === 0) return { x: framing.x, y: framing.y };
  const sorted = [...keys].sort((a, b) => a.t - b.t);
  if (t <= sorted[0].t) return { x: sorted[0].x, y: sorted[0].y };
  const last = sorted[sorted.length - 1];
  if (t >= last.t) return { x: last.x, y: last.y };
  const i = sorted.findIndex((k) => k.t > t);
  const a = sorted[i - 1];
  const b = sorted[i];
  const p = easeInOut((t - a.t) / (b.t - a.t));
  return { x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p };
}

/**
 * Règle le cadre à l'instant `t` :
 * - cadrage fixe : change simplement la position ;
 * - cadrage animé : modifie le point le plus proche (à moins de 0,2 s) ou en ajoute un.
 */
export function setFramingAt(framing: Framing, t: number, pos: { x: number; y: number }): Framing {
  const x = clamp(pos.x, 0, 1);
  const y = clamp(pos.y, 0, 1);
  const keys = framing.keyframes;
  if (!keys || keys.length === 0) return { ...framing, x, y };
  const near = keys.findIndex((k) => Math.abs(k.t - t) <= KEYFRAME_SNAP_SECONDS);
  const next =
    near >= 0 ? keys.map((k, i) => (i === near ? { ...k, x, y } : k)) : [...keys, { t, x, y }];
  return { ...framing, keyframes: next.sort((a, b) => a.t - b.t) };
}

/** Passe en cadrage animé : un point au début de l'extrait, un autre à l'instant `t`. */
export function addKeyframe(framing: Framing, clipStart: number, t: number): Framing {
  const here = framingAt(framing, t);
  const keys = framing.keyframes?.length
    ? framing.keyframes
    : [{ t: clipStart, x: framing.x, y: framing.y }];
  if (keys.some((k) => Math.abs(k.t - t) <= KEYFRAME_SNAP_SECONDS)) return { ...framing, keyframes: keys };
  return { ...framing, keyframes: [...keys, { t, ...here }].sort((a, b) => a.t - b.t) };
}

/** Retire un point ; avec un seul point restant, le cadrage redevient fixe à cette position. */
export function removeKeyframe(framing: Framing, t: number): Framing {
  const keys = (framing.keyframes ?? []).filter((k) => k.t !== t);
  if (keys.length <= 1) {
    const last = keys[0] ?? framingAt(framing, t);
    return { mode: framing.mode, x: last.x, y: last.y };
  }
  return { ...framing, keyframes: keys };
}

/**
 * Le montage automatique de ce clip est-il à (re)calculer ?
 * - jamais calculé (composition absente ; null = recadrage simple choisi : on n'y touche pas) ;
 * - calculé automatiquement pour d'autres bornes (le clip a été raccourci ou allongé).
 * Un montage modifié à la main n'est jamais remplacé.
 */
/**
 * Version du moteur de montage automatique. La changer quand le moteur s'améliore : les montages
 * automatiques calculés par une version précédente sont refaits une fois (jamais un montage
 * modifié à la main), et les résultats gardés en mémoire sont ignorés.
 * 8 (10 novembre 2026) : webcam repérée plus souvent (petites, floues, hors des coins, grosses
 *   face cam, visages du jeu) et écran du bas sans le streamer.
 * 9 (12 novembre 2026) : en live, le cadrage suit les changements de scène (webcam retirée →
 *   carré flouté, streamer en plein écran → plein écran).
 * 10 (12 novembre 2026) : changements de scène fiables sur de vrais lives : chaque période sans
 *   webcam est jugée d'un bloc (visage raté une image sur deux, fausses coupures, fondu lent).
 * 11 (12 novembre 2026) : chaque scène est un plan à part dans la timeline (coupure à chaque
 *   changement de scène), sélectionnable pour changer son cadrage à la main.
 * 12 (13 novembre 2026) : montage intelligent en deux étapes. 1. Découpage en scènes à chaque
 *   changement de l'image (coupure ou fondu, instant exact retrouvé image par image) ; 2. pour
 *   chaque scène, cadrage recalculé pour elle seule (webcam, plein écran, écran seul ; webcam
 *   cherchée dans la scène). Un plan par scène.
 * 13 (14 novembre 2026) : diviseur de scènes à deux niveaux. Toutes les images sont lues (instants
 *   réels, fréquence variable comprise) ; moteur 1 : plans (coupures, fondus, fondus enchaînés,
 *   sans couper pour un mouvement de caméra, une personne qui bouge ou la lumière) ; moteur 2 :
 *   scènes narratives (plans d'un même lieu réunis). Découpage modifiable à la main.
 * 14 (14 novembre 2026) : transitions de logiciel de direct (webcam qui s'agrandit, « stinger »)
 *   reconnues comme une seule transition, avec son intervalle ; le cadrage change avec elle.
 * 15 (14 novembre 2026) : cadrage optimal recalculé pour CHAQUE plan (plus de plan court rattaché à
 *   son voisin ni de scène de 2 s minimum pour le cadrage) ; transitions de cadrage annulées : le
 *   cadrage change net, pile au changement de plan.
 * 16 (18 novembre 2026) : compositions à plusieurs personnes (duo, trio, quad : une zone par visage)
 *   et préférences de cadrage de l'utilisateur (styles exclus jamais choisis, style préféré favorisé).
 * 17 (24 novembre 2026) : huit styles (Carré séparé de Fit ; Screen Share, écran en haut, distinct
 *   du Gameplay, webcam en haut sur un tiers) ; personnes SUIVIES d'une image à l'autre dans chaque
 *   plan (une détection ratée ne fait plus disparaître une personne), gardées dans le plan.
 * 18 (24 novembre 2026) : personne qui parle (bouches lues par MediaPipe quand plusieurs personnes
 *   sont à l'image, comparées pendant que la voix est entendue) : elle passe devant (case du haut
 *   en Three, gardée en Split), le plein écran la suit avec une coupe nette à chaque prise de parole.
 * 19 (25 novembre 2026) : Screen Share passe le streamer en haut, l'écran en bas ; choisi à la place
 *   du Gameplay quand la bande du Gameplay coupe la tête du streamer. Webcam montrée rognée autour
 *   de la tête (plus au centre de l'incrustation : tête coupée, bas sombre), cadre médian du plan.
 * 20 (29 novembre 2026) : bandes noires incrustées dans la source (film 2,39:1, vidéo 4:3 ou de
 *   téléphone dans un fichier 16:9) repérées ; chaque cadre reste dans l'image utile.
 * 21 (29 novembre 2026) : bord de webcam devant un décor de jeu immobile (ciel) gardé quand il se
 *   prolonge, droit, au-delà du visage (la webcam ne déborde plus sur le jeu) ; bas du visage pris
 *   à 90 % du temps, pas au pire instant (accroche centrée sur la jonction). Analyse approfondie :
 *   bords de la webcam vérifiés par l'IA sur une image, calés sur les bords nets (webcam-ai.ts).
 */
export const MONTAGE_ENGINE = 21;

export function needsAutoMontage(clip: Clip): boolean {
  const c = clip.composition;
  if (c === undefined) return true;
  if (c === null || !c.auto || !c.segments.length) return false;
  // Découpage corrigé à la main : jamais remplacé sans confirmation (bouton « Nouvelle analyse »).
  if (c.structure?.edited) return false;
  // Montage automatique d'une version précédente du moteur : refait une fois.
  if ((c.engine ?? 0) < MONTAGE_ENGINE) return true;
  const first = c.segments[0].start;
  const last = c.segments[c.segments.length - 1].end;
  return Math.abs(first - clip.start) > 0.05 || Math.abs(last - clip.end) > 0.05;
}

/** Le clip a-t-il besoin du rendu image par image (accroche, sous-titres, cadrage animé, B-Roll) ? */
export function needsCompositing(clip: Clip): boolean {
  return Boolean(
    (clip.composition && clip.composition.segments.length > 0) ||
      (clip.hook && clip.hook.text.trim()) ||
      (clip.subtitles && clip.subtitles.cues.length > 0) ||
      (clip.framing.keyframes && clip.framing.keyframes.length > 0) ||
      (clip.tighten?.enabled && (clip.tighten.cuts.length > 0 || Boolean(clip.tighten.retakes?.length))) ||
      // B-Roll : des vidéos d'illustration à poser sur certains passages.
      (clip.broll?.status === "ready" && clip.broll.slots.some((s) => s.choice && s.end > clip.start && s.start < clip.end)),
  );
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function newId(): string {
  if (typeof crypto !== "undefined" && "randomUUID" in crypto) {
    return crypto.randomUUID().slice(0, 8);
  }
  return Math.random().toString(36).slice(2, 10);
}

// ---------- Chevauchements entre extraits ----------
// Deux extraits ne peuvent pas se superposer (des bords qui se touchent sont permis).

const EPS = 0.001;

/** Premier extrait (et son numéro, à partir de 1) qui chevauche la plage donnée. */
export function overlappingClip(
  range: { id?: string; start: number; end: number },
  clips: Clip[],
): { clip: Clip; number: number } | null {
  for (let i = 0; i < clips.length; i++) {
    const c = clips[i];
    if (c.id === range.id) continue;
    if (range.start < c.end - EPS && range.end > c.start + EPS) return { clip: c, number: i + 1 };
  }
  return null;
}

const mmss = (s: number) => {
  const m = Math.floor(s / 60);
  const sec = Math.floor(s % 60);
  return `${m}:${String(sec).padStart(2, "0")}`;
};

/** Message d'erreur si la plage chevauche un extrait existant, sinon null. */
export function overlapError(range: { id?: string; start: number; end: number }, clips: Clip[]): string | null {
  const hit = overlappingClip(range, clips);
  return hit
    ? t.errors.overlap(hit.number, mmss(hit.clip.start), mmss(hit.clip.end))
    : null;
}
