/**
 * Personnes d'un plan, SUIVIES d'une image à l'autre (moteur 17).
 *
 * Avant : on comptait les visages image par image ; un seul visage raté (tête tournée, flou) et le
 * plan n'avait « plus » le bon nombre de personnes. Maintenant :
 * 1. chaque visage est rattaché à la personne la plus proche de l'image précédente (distance
 *    comptée en tailles de visage, donc juste en plan large comme en gros plan) ;
 * 2. une personne non repérée sur une image entre deux images où elle l'est compte comme présente ;
 * 3. on garde les personnes présentes une bonne partie du plan (PEOPLE.minPresence) et assez
 *    grandes par rapport à la plus grande (les petits visages du décor, d'une affiche, sont écartés) ;
 * 4. elles sont classées de la plus importante à la moins importante : présence, taille et, quand
 *    elle est mesurée, la part du plan où elles parlent.
 *
 * Personne qui parle (moteur 18) : sur chaque image, celle dont la bouche (FaceBox.mouth) bouge
 * nettement le plus, pendant qu'une voix est entendue. On compare les personnes entre elles (pas de
 * seuil absolu seul) : un rire ou une moue de celui qui écoute ne suffit pas à le faire passer devant.
 * Puis `activeSpeaker` : la personne suivie, qui ne change que quand une autre parle vraiment.
 * Sur chaque image, chaque personne a son visage (repéré, sinon le plus proche dans le temps).
 *
 * Calcul pur (tests/people.test.ts).
 */
import type { FaceBox } from "../ai/faces";
import type { PlanPerson } from "../edit-plan";

export const PEOPLE = {
  /** Même personne d'une image à l'autre : centre à moins de cette distance, en hauteurs de visage. */
  sameDistance: 1.2,
  /** Même personne : taille du visage à moins de ce rapport (1,8 = jusqu'à 80 % plus grand). */
  sameSize: 1.8,
  /** Une personne qui disparaît plus longtemps que ce nombre d'images est une nouvelle piste. */
  maxGap: 4,
  /** Présence minimale dans le plan pour compter comme une personne à l'image. */
  minPresence: 0.4,
  /** Visage au moins aussi grand que cette part du plus grand (décor écarté). */
  minRatio: 0.6,
  /** Au plus quatre personnes gardées (la composition la plus large a quatre cases). */
  max: 4,
  /**
   * Mouvement moyen de la bouche (ouverture, 0 à 1, d'une image à l'autre) au-delà duquel on parle.
   * Mesuré le 24/11 sur les vidéos d'essai (visages de webcam, 13 à 16 % de la hauteur) : visage
   * immobile, médiane 0,001 (au plus 0,002 sur les passages calmes) ; bouche qui remue, médiane
   * 0,006 (0,004 à 0,019). MediaPipe lit des valeurs faibles sur ces petits visages. À revoir sur un
   * vrai podcast à plusieurs.
   */
  talkMotion: 0.004,
  /**
   * … et au moins ce multiple de celui de la personne suivante : la comparaison entre personnes est
   * le vrai critère (le seuil absolu, bas, écarte seulement les visages immobiles).
   */
  talkLead: 1.8,
  /** Images consécutives où une autre personne parle avant de passer à elle (à 3 images/s : 0,7 s). */
  switchFrames: 2,
};

export interface TrackedPerson extends PlanPerson {
  /** Visage de la personne à chaque image (repéré, sinon celui de l'image repérée la plus proche). */
  faces: FaceBox[];
  /** Images où elle est réellement repérée. */
  seen: boolean[];
  /** Images où elle parle (vide si les bouches n'ont pas été lues). */
  talking: boolean[];
}

const median = (v: number[]) => {
  const s = [...v].sort((a, b) => a - b);
  return s.length ? s[Math.floor(s.length / 2)] : 0;
};

interface Track {
  boxes: (FaceBox | null)[];
  last: FaceBox;
  lastFrame: number;
}

/**
 * Personnes suivies sur les images d'un plan. `aspect` = largeur / hauteur de la source (pour
 * compter les distances horizontales comme les verticales). `voice` (facultatif) : pour chaque
 * image, une voix est-elle entendue (undefined : on ne sait pas, seules les bouches comptent).
 */
export function trackPersons(frames: FaceBox[][], aspect: number, voice?: (boolean | undefined)[]): TrackedPerson[] {
  const n = frames.length;
  if (!n) return [];
  const tracks: Track[] = [];
  frames.forEach((faces, k) => {
    // Toutes les paires (visage, piste encore vivante) possibles, de la plus proche à la plus lointaine.
    const pairs: { f: number; t: number; d: number }[] = [];
    faces.forEach((face, f) =>
      tracks.forEach((tr, t) => {
        if (k - tr.lastFrame > PEOPLE.maxGap) return;
        const size = Math.max(face.h, tr.last.h);
        const ratio = Math.max(face.h, tr.last.h) / Math.max(1e-6, Math.min(face.h, tr.last.h));
        if (ratio > PEOPLE.sameSize) return;
        const d = Math.hypot((face.cx - tr.last.cx) * aspect, face.cy - tr.last.cy) / size;
        if (d <= PEOPLE.sameDistance) pairs.push({ f, t, d });
      }),
    );
    pairs.sort((a, b) => a.d - b.d);
    const usedF = new Set<number>();
    const usedT = new Set<number>();
    for (const p of pairs) {
      if (usedF.has(p.f) || usedT.has(p.t)) continue;
      usedF.add(p.f);
      usedT.add(p.t);
      const tr = tracks[p.t];
      tr.boxes[k] = faces[p.f];
      tr.last = faces[p.f];
      tr.lastFrame = k;
    }
    faces.forEach((face, f) => {
      if (usedF.has(f)) return;
      const boxes: (FaceBox | null)[] = new Array(n).fill(null);
      boxes[k] = face;
      tracks.push({ boxes, last: face, lastFrame: k });
    });
  });

  const talking = talkingOf(tracks.map((tr) => tr.boxes.map((b) => b?.mouth)), voice);
  const measured = tracks.some((tr) => tr.boxes.some((b) => b?.mouth !== undefined));

  const people = tracks.map((tr, i) => {
    const seen = tr.boxes.map((b) => b !== null);
    // Une image ratée entre deux images où la personne est là compte comme présente.
    let present = 0;
    for (let k = 0; k < n; k++) if (seen[k] || (seen[k - 1] && seen[k + 1])) present++;
    const known = tr.boxes.filter((b): b is FaceBox => b !== null);
    const box = { cx: median(known.map((b) => b.cx)), cy: median(known.map((b) => b.cy)), w: median(known.map((b) => b.w)), h: median(known.map((b) => b.h)) };
    // Visage à chaque image : le repéré, sinon celui de l'image repérée la plus proche dans le temps.
    const faces = tr.boxes.map((b, k) => {
      if (b) return b;
      for (let d = 1; d < n; d++) {
        const near = tr.boxes[k - d] ?? tr.boxes[k + d];
        if (near) return near;
      }
      return { ...box, score: 0 };
    });
    const person: TrackedPerson = { ...box, presence: present / n, faces, seen, talking: measured ? talking[i] : [] };
    if (measured) person.speaking = talking[i].filter(Boolean).length / n;
    return person;
  });

  const kept = people.filter((p) => p.presence >= PEOPLE.minPresence);
  const biggest = Math.max(0, ...kept.map((p) => p.h));
  return kept
    .filter((p) => p.h >= biggest * PEOPLE.minRatio)
    .sort((a, b) => importance(b) - importance(a) || a.cx - b.cx)
    .slice(0, PEOPLE.max);
}

/**
 * Qui parle, image par image : pour chaque piste, mouvement moyen de la bouche sur environ une
 * seconde autour de l'image ; parle celle qui bouge le plus, assez (PEOPLE.talkMotion) et nettement
 * plus que la suivante (PEOPLE.talkLead), pendant qu'une voix est entendue.
 */
export function talkingOf(mouths: (number | undefined)[][], voice?: (boolean | undefined)[]): boolean[][] {
  const n = mouths[0]?.length ?? 0;
  const motion = mouths.map((m) =>
    m.map((_, k) => {
      const diffs: number[] = [];
      for (let j = Math.max(1, k - 1); j <= Math.min(n - 1, k + 2); j++) {
        const a = m[j - 1];
        const b = m[j];
        if (a !== undefined && b !== undefined) diffs.push(Math.abs(b - a));
      }
      return diffs.length ? diffs.reduce((s, d) => s + d, 0) / diffs.length : -1;
    }),
  );
  const out = mouths.map(() => new Array<boolean>(n).fill(false));
  for (let k = 0; k < n; k++) {
    if (voice?.[k] === false) continue;
    const order = motion.map((m, i) => ({ i, v: m[k] })).filter((x) => x.v >= 0).sort((a, b) => b.v - a.v);
    const [best, next] = order;
    if (best && best.v >= PEOPLE.talkMotion && (!next || best.v >= next.v * PEOPLE.talkLead)) out[best.i][k] = true;
  }
  return out;
}

/**
 * La personne à montrer à chaque image (indice dans `persons`, -1 : personne n'a parlé) : elle
 * reste la même tant qu'une autre ne parle pas pendant PEOPLE.switchFrames images d'affilée, puis
 * on passe à l'autre dès sa première image (coupe pile quand elle commence). Avant la première
 * parole : la première personne qui parle.
 */
export function activeSpeaker(persons: Pick<TrackedPerson, "talking">[], n: number): number[] {
  const out = new Array<number>(n).fill(-1);
  let cur = -1;
  let pending = -1;
  let count = 0;
  for (let k = 0; k < n; k++) {
    const now = persons.findIndex((p) => p.talking[k]);
    if (now < 0 || now === cur) count = 0;
    else if (cur < 0) cur = now;
    else {
      count = pending === now ? count + 1 : 1;
      pending = now;
      if (count >= PEOPLE.switchFrames) {
        cur = now;
        count = 0;
        for (let j = k - PEOPLE.switchFrames + 1; j < k; j++) out[j] = cur;
      }
    }
    out[k] = cur;
  }
  const first = out.find((x) => x >= 0);
  if (first !== undefined) for (let k = 0; k < n && out[k] < 0; k++) out[k] = first;
  return out;
}

/**
 * Importance d'une personne dans le plan : présence et taille ; la parole compte double quand
 * elle est mesurée (c'est elle que le spectateur suit).
 */
export const importance = (p: PlanPerson) => p.presence * Math.sqrt(p.h) * (1 + 2 * (p.speaking ?? 0));

/** La personne telle qu'elle est gardée dans le plan (sans le détail image par image). */
export const planPerson = (p: TrackedPerson): PlanPerson => {
  const r = (v: number) => Math.round(v * 1e4) / 1e4;
  return { cx: r(p.cx), cy: r(p.cy), w: r(p.w), h: r(p.h), presence: r(p.presence), ...(p.speaking !== undefined ? { speaking: r(p.speaking) } : {}) };
};
