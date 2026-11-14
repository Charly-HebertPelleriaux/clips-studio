/**
 * Banc d'essai du diviseur de scènes : vidéos fabriquées à partir des vidéos d'essai réelles
 * (public/samples) et de mires animées, avec leur VÉRITÉ TERRAIN (annotations) connue par
 * construction : chaque plan, chaque transition (instant ou intervalle), chaque scène narrative.
 *
 * Sources réelles :
 * - V : test_visage.MOV, une personne filmée au téléphone (caméra tenue à la main) ;
 * - R : test-live.mp4, le streamer dans sa pièce (caméra fixe, gestes) ;
 * - O : test-live.mp4, disposition « écran + webcam incrustée » du live.
 * Mires : M (fractale qui zoome), L (jeu de la vie), T (mire testsrc2), G (dégradés mouvants).
 *
 * Trois cadrages d'un même lieu (large, serré, autre angle) = plans différents, même scène.
 */

export const FPS = 30;
export const W = 960;
export const H = 540;

/** Un plan à fabriquer : source, cadrage, début dans la source, durée en images. */
export interface ShotSpec {
  src: keyof typeof SOURCES;
  /** Début dans la source (s). */
  ss: number;
  frames: number;
  /** Lieu (vérité terrain des scènes : même lieu contigu = même scène, sauf `scene` explicite). */
  place: string;
  /** Numéro de scène narrative (vérité terrain). */
  scene: number;
  /** Filtres ajoutés (mouvement de caméra, lumière…). */
  extra?: string;
}

/** Transition AVANT ce plan (rien = coupure franche). */
export interface Joined {
  shot: ShotSpec;
  transition?: { type: XfadeType; frames: number };
}

export type XfadeType =
  | "fade"
  | "fadeblack"
  | "fadewhite"
  | "dissolve"
  | "wipeleft"
  | "slideleft"
  | "circleopen"
  | "smoothleft"
  | "pixelize"
  | "radial";

/** Sources : fichier (dans public/samples) ou générateur ffmpeg, et cadrage de base. */
export const SOURCES = {
  V_wide: { file: "test_visage.MOV", vf: "crop=1920:1080:0:200" },
  V_close: { file: "test_visage.MOV", vf: "crop=960:540:480:300" },
  V_side: { file: "test_visage.MOV", vf: "crop=1500:844:420:140,hflip,colorbalance=rs=0.06:gs=0.02:bs=-0.06" },
  V_punch: { file: "test_visage.MOV", vf: "crop=1632:918:144:240" },
  V_full: { file: "test_visage.MOV", vf: "crop=1920:1080:0:200" },
  R_wide: { file: "test-live.mp4", vf: "crop=640:360:0:0" },
  R_close: { file: "test-live.mp4", vf: "crop=320:180:130:30" },
  O: { file: "test-live.mp4", vf: "crop=640:360:0:0" },
  M: { lavfi: "mandelbrot=s=960x540:rate=30:maxiter=200", vf: "null" },
  L: { lavfi: "life=s=480x270:rate=30:mold=8:ratio=0.18:death_color=#2b1d58:life_color=#f0c040,scale=960:540:flags=neighbor", vf: "null" },
  T: { lavfi: "testsrc2=s=960x540:rate=30", vf: "null" },
  G: { lavfi: "gradients=s=960x540:rate=30:speed=0.02:n=4:seed=7", vf: "null" },
  G2: { lavfi: "gradients=s=960x540:rate=30:speed=0.03:n=3:seed=21:c0=0x203040:c1=0x405060:c2=0x2c3c4c", vf: "null" },
} as const;

/** Une vidéo du banc. */
export interface Scenario {
  name: string;
  description: string;
  /** Ce qu'on vérifie. */
  checks: string[];
  parts: Joined[];
  /** Filtre appliqué à toute la vidéo assemblée (éclairage…). */
  global?: string;
  /** Fréquence d'images variable : images retirées (expression `select`) après assemblage à 60 i/s. */
  vfr?: string;
}

const s = (src: ShotSpec["src"], ss: number, seconds: number, place: string, scene: number, extra?: string): ShotSpec => ({
  src,
  ss,
  frames: Math.round(seconds * FPS),
  place,
  scene,
  extra,
});
const cut = (shot: ShotSpec): Joined => ({ shot });
const x = (type: XfadeType, seconds: number, shot: ShotSpec): Joined => ({ shot, transition: { type, frames: Math.round(seconds * FPS) } });

/**
 * Mouvement de caméra virtuel (zoompan) sur V, 30 s, toujours continu (aucun saut de cadre) :
 * panoramique lent, retour, zoom avant, panoramique éclair aller-retour, inclinaison, caméra
 * tremblée, dézoom rapide.
 */
function cameraMoves(): string {
  const T = "(on/30)";
  // Interpolation douce de a à b entre les instants t0 et t1.
  const ease = (a: number, b: number, t0: number, t1: number) => `(${a}+(${b - a})*(3*pow(((${T}-${t0})/${t1 - t0}),2)-2*pow(((${T}-${t0})/${t1 - t0}),3)))`;
  const pw = (pieces: [number, string][], last: string) => pieces.reduceRight((acc, [t, e]) => `if(lt(${T},${t}),${e},${acc})`, last);
  const z = pw(
    [
      [9, "1.4"],
      [14, ease(1.4, 2.6, 9, 14)],
      [24, "2.6"],
      [24.5, ease(2.6, 1.0, 24, 24.5)],
    ],
    "1.0",
  );
  const range = "(iw-iw/zoom)";
  const shake = `(min(1,max(0,(${T}-18)/0.4))*min(1,max(0,(24-${T})/0.4))*(26*sin(on*1.9)+15*sin(on*0.73)))`;
  const xf = pw(
    [
      [3, "0.5"],
      [4, ease(0.5, 0.05, 3, 4)],
      [9, ease(0.05, 0.95, 4, 9)],
      [10, ease(0.95, 0.5, 9, 10)],
      [14, "0.5"],
      [14.4, ease(0.5, 0.95, 14, 14.4)],
      [15, ease(0.95, 0.05, 14.4, 15)],
      [18, ease(0.05, 0.5, 15, 18)],
    ],
    "0.5",
  );
  const yrange = "(ih-ih/zoom)";
  const yf = `if(between(${T},15,18),0.4+0.35*sin((${T}-15)*2.0944),0.4)`;
  return `zoompan=z='${z}':x='${range}*${xf}+${shake}':y='${yrange}*(${yf})+0.6*${shake}':d=1:s=960x540:fps=30`;
}

/** Éclairage : baisse lente, extinction brusque, flash, balance des blancs, papillotement. */
const LIGHTING =
  "eq=eval=frame:" +
  "brightness='if(between(t,3,6),-(t-3)/3*0.3,if(between(t,6,8),-0.3,if(between(t,8,10),-0.3+(t-8)/2*0.3,if(between(t,13,17),-0.22,if(between(t,20,20.1),0.55,if(between(t,26,29),0.07*sin(6.283*3*t),0))))))':" +
  "contrast='if(between(t,13,17),0.65,1)',hue=h='if(between(t,22,25),(t-22)*12,if(gt(t,25),36,0))'";

export const SCENARIOS: Scenario[] = [
  {
    name: "interview",
    description: "Interview filmée à plusieurs caméras (large, serré, autre angle) puis changement de lieu.",
    checks: ["chaque changement d'angle = un plan", "les angles d'un même lieu = une scène", "changement de lieu = nouvelle scène"],
    parts: [
      cut(s("V_wide", 0, 6, "V", 0)),
      cut(s("V_close", 6, 4, "V", 0)),
      cut(s("V_side", 10, 4, "V", 0)),
      cut(s("V_close", 14, 5, "V", 0)),
      cut(s("V_wide", 19, 5, "V", 0)),
      cut(s("R_wide", 37, 6, "R", 1)),
      cut(s("R_close", 43, 6, "R", 1)),
      cut(s("R_wide", 49, 4, "R", 1)),
    ],
  },
  {
    name: "camera-mouvement",
    description: "Une seule prise : panoramique lent, zoom avant, panoramique éclair, inclinaison, caméra tremblée, dézoom rapide.",
    checks: ["aucun plan inventé par le mouvement de caméra ou le zoom"],
    parts: [cut(s("V_full", 0, 30, "V", 0, cameraMoves()))],
  },
  {
    name: "mouvements-humains",
    description: "Le streamer gesticule devant sa caméra (vraie vidéo), puis une vraie coupure vers un autre moment.",
    checks: ["aucun plan inventé par les gestes", "la vraie coupure est trouvée"],
    parts: [cut(s("R_wide", 37, 19, "R", 0)), cut(s("R_wide", 966, 12, "R", 0))],
  },
  {
    name: "eclairage",
    description: "Une seule prise : la lumière baisse, s'éteint d'un coup puis revient, flash, balance des blancs, papillotement.",
    checks: ["aucun plan inventé par la lumière", "le flash n'est pas une coupure"],
    parts: [cut(s("V_wide", 0, 30, "V", 0))],
    global: LIGHTING,
  },
  {
    name: "fondus",
    description: "Fondu au noir, fondu enchaîné long, fondu au blanc, volet, glissé, ouverture en cercle, fondu enchaîné court.",
    checks: ["chaque transition progressive est trouvée (intervalle)", "aucun plan de quelques images inventé dans une transition"],
    parts: [
      cut(s("V_wide", 0, 6, "V", 0)),
      x("fadeblack", 1.0, s("R_wide", 37, 6, "R", 1)),
      x("fade", 2.0, s("M", 0, 7, "M", 2)),
      x("fadewhite", 0.8, s("O", 60, 6, "O", 3)),
      x("wipeleft", 0.6, s("V_close", 8, 6, "V", 4)),
      x("slideleft", 0.5, s("T", 0, 5, "T", 5)),
      x("circleopen", 1.0, s("R_close", 45, 6, "R", 6)),
      x("dissolve", 1.2, s("G", 0, 6, "G", 7)),
      x("fade", 0.5, s("V_side", 15, 5, "V", 8)),
    ],
  },
  {
    name: "film",
    description: "Montage rapide : plans de 0,4 à 3 s, trois lieux, retour au premier lieu, un fondu enchaîné.",
    checks: ["plans très courts (12 images) trouvés", "instant exact de chaque coupure", "scènes = lieux"],
    parts: [
      cut(s("V_wide", 0, 2, "V", 0)),
      cut(s("V_close", 2, 1.2, "V", 0)),
      cut(s("V_side", 3.2, 0.5, "V", 0)),
      cut(s("V_close", 3.7, 1.8, "V", 0)),
      cut(s("V_wide", 5.5, 0.4, "V", 0)),
      cut(s("V_side", 5.9, 2.5, "V", 0)),
      cut(s("V_close", 8.4, 1.5, "V", 0)),
      cut(s("R_wide", 38, 2, "R", 1)),
      cut(s("R_close", 40, 1, "R", 1)),
      cut(s("R_wide", 41, 0.6, "R", 1)),
      cut(s("R_close", 41.6, 2.2, "R", 1)),
      cut(s("R_wide", 43.8, 1.4, "R", 1)),
      x("fade", 0.7, s("M", 0, 3, "M", 2)),
      cut(s("M", 12, 0.5, "M", 2)),
      cut(s("M", 25, 2.5, "M", 2)),
      cut(s("V_wide", 12, 1.5, "V", 3)),
      cut(s("V_close", 13.5, 0.8, "V", 3)),
      cut(s("V_wide", 14.3, 2, "V", 3)),
      cut(s("V_side", 16.3, 1.6, "V", 3)),
    ],
  },
  {
    name: "lieux",
    description: "Plusieurs lieux (pièce du téléphone, pièce du streamer, écran du live, mires) avec 2 ou 3 plans chacun.",
    checks: ["une scène par lieu", "plans de chaque lieu gardés"],
    parts: [
      cut(s("V_wide", 0, 4, "V", 0)),
      cut(s("V_close", 4, 3, "V", 0)),
      cut(s("R_wide", 39, 4, "R", 1)),
      cut(s("R_close", 43, 3, "R", 1)),
      cut(s("R_wide", 46, 3, "R", 1)),
      cut(s("M", 0, 5, "M", 2)),
      cut(s("L", 0, 4, "L", 3)),
      cut(s("T", 0, 4, "T", 4)),
      cut(s("V_side", 20, 4, "V", 5)),
      cut(s("V_wide", 24, 4, "V", 5)),
    ],
  },
  {
    name: "similaires",
    description: "Coupures discrètes : coupes dans le temps au même cadrage (« jump cuts »), zoom de recadrage, dégradés presque identiques.",
    checks: ["coupures entre images très ressemblantes trouvées", "un même lieu reste une scène"],
    parts: [
      cut(s("V_wide", 0, 5, "V", 0)),
      cut(s("V_wide", 9, 5, "V", 0)),
      cut(s("V_punch", 14, 5, "V", 0)),
      cut(s("V_wide", 22, 5, "V", 0)),
      cut(s("G", 0, 5, "G", 1)),
      cut(s("G", 20, 5, "G", 1)),
    ],
  },
  {
    name: "frequence-variable",
    description: "Montage avec coupures et un fondu, images à intervalles irréguliers (fréquence variable, images manquantes).",
    checks: ["instants exacts malgré la fréquence variable (PTS)", "aucune coupure inventée par une image manquante"],
    parts: [
      cut(s("V_wide", 0, 4, "V", 0)),
      cut(s("V_close", 4, 3, "V", 0)),
      cut(s("R_wide", 39, 4, "R", 1)),
      x("fade", 1.0, s("M", 0, 5, "M", 2)),
      cut(s("V_side", 10, 3.3, "V", 3)),
      cut(s("O", 62, 4, "O", 4)),
    ],
    // Assemblé à 30 i/s puis : une image sur 3 retirée entre 3 et 9 s (20 i/s), des images
    // isolées retirées ailleurs, et 2 trous de 4 images.
    vfr: "not(between(t,3,9)*eq(mod(n,3),1))*not(eq(mod(n,17),5))*not(between(t,15.0,15.14))*not(between(t,21.5,21.64))",
  },
];

/** Vérité terrain déduite de la construction. */
export interface Truth {
  name: string;
  duration: number;
  /** Frontières de plans : coupure (a = b) ou transition progressive [a, b], en secondes. */
  boundaries: { a: number; b: number; type: "cut" | XfadeType }[];
  /** Frontières de scènes narratives (instants, ou intervalles de transition). */
  sceneBoundaries: { a: number; b: number }[];
  shots: { start: number; end: number; place: string; scene: number }[];
}

export function truthOf(sc: Scenario): Truth {
  let length = 0;
  const boundaries: Truth["boundaries"] = [];
  const sceneBoundaries: Truth["sceneBoundaries"] = [];
  const shots: Truth["shots"] = [];
  sc.parts.forEach((p, k) => {
    const len = p.shot.frames / FPS;
    if (k === 0) {
      shots.push({ start: 0, end: len, place: p.shot.place, scene: p.shot.scene });
      length = len;
      return;
    }
    const d = p.transition ? p.transition.frames / FPS : 0;
    const a = length - d;
    const b = length;
    boundaries.push({ a, b, type: p.transition?.type ?? "cut" });
    if (p.shot.scene !== sc.parts[k - 1].shot.scene) sceneBoundaries.push({ a, b });
    shots[shots.length - 1].end = (a + b) / 2;
    shots.push({ start: (a + b) / 2, end: length + len - d, place: p.shot.place, scene: p.shot.scene });
    length = length + len - d;
  });
  return { name: sc.name, duration: length, boundaries, sceneBoundaries, shots };
}
