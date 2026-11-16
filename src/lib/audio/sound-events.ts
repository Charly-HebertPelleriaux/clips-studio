/**
 * Événements sonores (rires, applaudissements, acclamations, cris, surprises, musique, bruits de
 * jeu, foule, sons inhabituels) : de la nature des sons aux signaux du moteur de sélection.
 *
 * 1. Le modèle YAMNet (MediaPipe, dans le navigateur : lib/audio/sound-classifier.ts) donne, pour
 *    chaque trame de 0,975 s, les catégories de sons les plus probables (521 catégories AudioSet).
 * 2. Ici (`SoundTrackBuilder`), elles sont regroupées en familles : une note de 0 à 100 par famille
 *    et par trame. C'est ce qui est gardé avec la transcription (`SoundTrack`, quelques dizaines de Ko).
 * 3. `analyzeSounds` en tire des événements : seuils propres à chaque famille, lissage (on entre
 *    au-dessus d'un seuil, on sort nettement en dessous), durée minimale, trames voisines fusionnées.
 *    Un même son n'est compté qu'une fois : une trame alimente un seul événement par famille, et
 *    deux familles qui se superposent (applaudissements pendant des acclamations) forment un seul
 *    événement, celui de la famille la plus forte. Les sons omniprésents dans la vidéo (fond
 *    musical, bruits de jeu continus, foule d'un stade) deviennent une ambiance, sans valeur de
 *    moment fort ; les sons fréquents comptent moins que les sons rares.
 * 4. `soundSignal` lit un passage avec sa transcription : un rire suivi d'une réaction, des
 *    applaudissements après une phrase, un bruit de jeu suivi d'une réaction… donnent quelques
 *    points (plafonnés). Un bruit de jeu isolé ne rapporte rien.
 *
 * Ces signaux s'ajoutent aux critères existants sans les remplacer. Sans modèle (non installé,
 * navigateur trop ancien), rien ne change : sélection d'après la parole et le volume, comme avant.
 * Calcul pur (tests/sound-events.test.ts).
 */
import type { Loudness } from "../video/loudness";
import type { TranscriptWord } from "../ai/transcript";

// ---------- Familles ----------

/** Familles reconnues par le modèle (et gardées trame par trame). */
export const LABEL_FAMILIES = ["laughter", "applause", "cheering", "scream", "surprise", "game", "music", "crowd", "speech"] as const;
export type LabelFamily = (typeof LABEL_FAMILIES)[number];
/** Familles d'événements : celles du modèle (sauf la parole) + les sons inhabituels (rareté). */
export type SoundFamily = Exclude<LabelFamily, "speech"> | "unusual";

/**
 * Catégorie YAMNet → famille. L'ordre compte : la première qui correspond l'emporte
 * (« Video game music » est un bruit de jeu, pas de la musique). Les noms sont ceux du modèle (anglais).
 */
const FAMILY_PATTERNS: [LabelFamily, RegExp][] = [
  ["laughter", /laugh|giggle|snicker|chuckle|chortle|titter/i],
  ["applause", /^(applause|clapping)$/i],
  ["cheering", /^(cheering|whoop)$/i],
  ["scream", /scream|shout|^yell$|bellow|battle cry/i],
  ["game", /video game|gunshot|gunfire|machine gun|fusillade|artillery|explosion|cap gun|^beep|bleep|laser|chiptune|^zing$|^boing$/i],
  ["surprise", /^(gasp|bang|boom|slam|thump, thud|whip|crack)$|smash|shatter|breaking/i],
  ["music", /music|singing|^song$|choir|guitar|piano|^drum|drum kit|synthesizer|orchestra|violin|trumpet|saxophone|rapping|beatboxing|jingle|^bass/i],
  ["crowd", /^crowd$|hubbub|speech noise|babble|^chatter$|children playing/i],
  ["speech", /^speech$|conversation|narration|monologue|child speech|kid speaking|^babbling$/i],
];

/**
 * Catégories qui ne peuvent pas être « inhabituelles » : trop générales (ambiance de pièce, bruit de
 * fond…), ou sons de voix que le modèle confond souvent avec la parole d'un streamer ou d'un invité
 * (fredonnement, sifflement, toux…). Mesuré sur un live de 28 min : « Humming », « Whistling »,
 * « Chant », « Pig » apparaissaient pendant que la personne parlait.
 */
const GENERIC =
  /inside|outside|noise|static|hum$|echo|reverber|silence|sound effect|^tick|click|typing|mechanism|vibration|throbbing|^animal$|domestic animals|^vehicle$|^environmental|^white|^pink|rustle|^wind$|breath|sigh|whisper|^male|^female|^sine wave|^tone$|sidetone|^radio$|humming|whistl|chant|mantra|yodel|groan|grunt|cough|sneeze|sniff|burp|hiccup|throat|wail|moan|sob|crying|howl|pant|gargl|snor|singing|choir|rapping|beatbox|^pig$|^oink$|heart|^fly|buzz|insect|mosquito|^bee/i;

export function familyOf(label: string): LabelFamily | null {
  for (const [family, re] of FAMILY_PATTERNS) if (re.test(label)) return family;
  return null;
}

// ---------- Piste sonore (gardée avec la transcription) ----------

export interface SoundStats {
  /** Chargement du modèle (ms), première fois dans la visite ; 0 s'il était déjà prêt. */
  loadMs: number;
  /** Temps de calcul du modèle (ms), dans le « worker » (n'occupe pas la page). */
  inferenceMs: number;
  /** Secondes de son classées, et secondes laissées de côté (retard trop important). */
  audioSeconds: number;
  skippedSeconds: number;
  /** Attente ajoutée à la fin de l'extraction pour que le classement se termine (ms). */
  waitMs: number;
}

export interface SoundTrack {
  version: 1;
  model: "yamnet";
  /** Durée d'une trame, en secondes (la trame i couvre [i·step, (i+1)·step[). */
  step: number;
  /** Note de chaque famille par trame, de 0 à 100 (familles absentes : jamais entendues). */
  families: Partial<Record<LabelFamily, number[]>>;
  /** Catégorie la plus probable hors familles et hors bruits généraux : indice dans `labels`, -1 sinon. */
  other: number[];
  otherScore: number[];
  labels: string[];
  stats?: SoundStats;
}

/** Une trame telle que renvoyée par le modèle : début (s) et catégories [indice, note 0–1]. */
export interface RawFrame {
  t: number;
  cats: [number, number][];
}

export const YAMNET_STEP = 0.975;

/** Assemble les trames reçues (dans n'importe quel ordre, sans doublon) en piste sonore. */
export class SoundTrackBuilder {
  private families = new Map<LabelFamily, number[]>();
  private other: number[] = [];
  private otherScore: number[] = [];
  private labels: string[] = [];
  private labelIndex = new Map<string, number>();
  private length = 0;
  readonly step: number;

  constructor(step = YAMNET_STEP) {
    this.step = step;
  }

  /** `names` : nom de chaque catégorie (indice du modèle → nom). */
  add(frames: RawFrame[], names: Record<number, string>): void {
    for (const f of frames) {
      const i = Math.round(f.t / this.step);
      if (i < 0 || !Number.isFinite(i)) continue;
      this.length = Math.max(this.length, i + 1);
      const best = new Map<LabelFamily, { max: number; sum: number }>();
      let other = -1;
      let otherScore = 0;
      for (const [index, score] of f.cats) {
        const name = names[index];
        if (!name || !(score > 0)) continue;
        const family = familyOf(name);
        if (family) {
          const b = best.get(family) ?? { max: 0, sum: 0 };
          b.max = Math.max(b.max, score);
          b.sum += score;
          best.set(family, b);
        } else if (!GENERIC.test(name) && score > otherScore) {
          otherScore = score;
          other = this.label(name);
        }
      }
      for (const [family, b] of best) {
        // Catégories voisines (« Laughter » et « Giggle ») : la plus forte, plus une part des autres.
        const value = Math.min(1, b.max + 0.5 * (b.sum - b.max));
        const arr = this.families.get(family) ?? [];
        arr[i] = Math.max(arr[i] ?? 0, Math.round(value * 100));
        this.families.set(family, arr);
      }
      if (other >= 0 && Math.round(otherScore * 100) > (this.otherScore[i] ?? 0)) {
        this.other[i] = other;
        this.otherScore[i] = Math.round(otherScore * 100);
      }
    }
  }

  private label(name: string): number {
    let i = this.labelIndex.get(name);
    if (i === undefined) {
      i = this.labels.length;
      this.labels.push(name);
      this.labelIndex.set(name, i);
    }
    return i;
  }

  get frames(): number {
    return this.length;
  }

  build(stats?: SoundStats): SoundTrack {
    const n = this.length;
    const dense = (a: number[] | undefined, fill: number) => Array.from({ length: n }, (_, i) => a?.[i] ?? fill);
    const families: Partial<Record<LabelFamily, number[]>> = {};
    for (const [family, arr] of this.families) families[family] = dense(arr, 0);
    return {
      version: 1,
      model: "yamnet",
      step: this.step,
      families,
      other: dense(this.other, -1),
      otherScore: dense(this.otherScore, 0),
      labels: [...this.labels],
      ...(stats ? { stats } : {}),
    };
  }
}

/** Piste lue depuis le cache : forme vérifiée (une donnée abîmée est ignorée, jamais une erreur). */
export function validTrack(v: unknown): v is SoundTrack {
  const s = v as SoundTrack | null;
  return Boolean(
    s && s.version === 1 && s.step > 0 && s.families && typeof s.families === "object" && Array.isArray(s.other) && Array.isArray(s.labels),
  );
}

// ---------- Événements ----------

export interface SoundEvent {
  family: SoundFamily;
  /** Instants dans la vidéo (s). */
  start: number;
  end: number;
  /** Instant le plus fort. */
  peak: number;
  /** Note du modèle au plus fort (0 à 1). */
  score: number;
  /** Son inhabituel : nom de la catégorie (anglais, celui du modèle). */
  label?: string;
  /** Autres familles entendues en même temps (comptées dans cet événement, pas à part). */
  with?: SoundFamily[];
  /** Son omniprésent dans la vidéo : ambiance, pas un moment fort. */
  ambient?: boolean;
  /**
   * « volume » : surprise repérée seulement par une hausse brutale du volume (aucun son reconnu).
   * Le volume compte déjà par ailleurs : seuls sa position (dès l'ouverture) et une réaction ajoutent des points.
   */
  source?: "volume";
}

export interface SoundAnalysis {
  events: SoundEvent[];
  /** Part des trames où chaque famille est entendue. */
  coverage: Partial<Record<LabelFamily, number>>;
  /** Poids de chaque famille dans cette vidéo (1 : rare, donc marquant ; 0 : ambiance). */
  salience: Partial<Record<SoundFamily, number>>;
  /** Musique quasi permanente (clip musical, fond sonore) : elle ne distingue aucun passage. */
  musicBed: boolean;
  step: number;
  frames: number;
}

interface FamilyRule {
  /** Note (0–100) pour entrer dans l'événement, et pour y rester. */
  enter: number;
  stay: number;
  /** Trames minimum ; une seule suffit si la note atteint `strong`. */
  minFrames: number;
  strong: number;
}

const RULES: Record<LabelFamily, FamilyRule> = {
  laughter: { enter: 30, stay: 18, minFrames: 2, strong: 45 },
  applause: { enter: 35, stay: 20, minFrames: 2, strong: 70 },
  cheering: { enter: 30, stay: 18, minFrames: 2, strong: 50 },
  scream: { enter: 35, stay: 20, minFrames: 2, strong: 50 },
  surprise: { enter: 40, stay: 25, minFrames: 1, strong: 40 },
  // Bruits de jeu souvent mêlés aux commentaires (notes plus basses) ; seuls, ils ne rapportent rien.
  game: { enter: 25, stay: 15, minFrames: 1, strong: 25 },
  music: { enter: 45, stay: 30, minFrames: 3, strong: 101 },
  crowd: { enter: 40, stay: 25, minFrames: 3, strong: 101 },
  speech: { enter: 50, stay: 30, minFrames: 1, strong: 50 },
};

/** Famille la plus forte d'abord quand deux se superposent. */
const PRIORITY: SoundFamily[] = ["cheering", "applause", "laughter", "scream", "surprise", "unusual", "game", "crowd", "music"];

/** Au-delà de cette part de la vidéo, une famille est une ambiance. */
const AMBIENT_COVERAGE = 0.35;
/** Son inhabituel : catégorie présente sur au plus cette part des trames… */
const RARE_SHARE = 0.015;
/** … et au plus ce nombre d'apparitions. */
const RARE_MAX_EVENTS = 3;
const UNUSUAL_MIN = 60;
/** … et la parole presque absente de la trame (sinon c'est souvent la voix, mal reconnue). */
const UNUSUAL_MAX_SPEECH = 30;
/** Surprise au volume : hausse brutale par rapport aux 2 s précédentes (dB). */
const JUMP_DB = 12;

const cache = new WeakMap<SoundTrack, WeakMap<object, SoundAnalysis> | SoundAnalysis>();
const NO_LOUDNESS = {};

/** Événements de la piste (calculés une fois par piste et par mesure du volume). */
export function analyzeSounds(track: SoundTrack, loudness?: Loudness): SoundAnalysis {
  let byLoudness = cache.get(track) as WeakMap<object, SoundAnalysis> | undefined;
  if (!byLoudness) {
    byLoudness = new WeakMap();
    cache.set(track, byLoudness);
  }
  const key = loudness ?? NO_LOUDNESS;
  const hit = byLoudness.get(key);
  if (hit) return hit;
  const result = computeAnalysis(track, loudness);
  byLoudness.set(key, result);
  return result;
}

function computeAnalysis(track: SoundTrack, loudness?: Loudness): SoundAnalysis {
  const step = track.step;
  const n = track.other.length;
  const at = (family: LabelFamily, i: number) => track.families[family]?.[i] ?? 0;

  const coverage: Partial<Record<LabelFamily, number>> = {};
  for (const f of LABEL_FAMILIES) {
    const arr = track.families[f];
    if (!arr || !n) continue;
    coverage[f] = arr.filter((v) => v >= RULES[f].stay).length / n;
  }
  const salience: Partial<Record<SoundFamily, number>> = {};
  for (const f of PRIORITY) {
    if (f === "unusual") {
      salience.unusual = 1;
      continue;
    }
    const c = coverage[f] ?? 0;
    // 1 jusqu'à 2 % de la vidéo, puis décroît ; ambiance au-delà de 35 %.
    salience[f] = c > AMBIENT_COVERAGE ? 0 : Math.max(0.3, Math.min(1, 1 - (c - 0.02) / 0.2));
  }

  // Volume rapporté aux trames (pour écarter les sons à peine audibles).
  const audible = (i: number): boolean => {
    if (!loudness?.db.length) return true;
    const from = Math.floor((i * step) / loudness.step);
    const to = Math.max(from + 1, Math.ceil(((i + 1) * step) / loudness.step));
    for (let k = from; k < to && k < loudness.db.length; k++) if (loudness.db[k] > -50) return true;
    return false;
  };

  // 1. Événements par famille (seuil d'entrée, seuil de maintien, durée minimale, trous d'une trame comblés).
  const raw: SoundEvent[] = [];
  for (const family of LABEL_FAMILIES) {
    if (family === "speech") continue;
    const arr = track.families[family];
    if (!arr) continue;
    const rule = RULES[family];
    let i = 0;
    while (i < n) {
      if (arr[i] < rule.enter || !audible(i)) {
        i++;
        continue;
      }
      let j = i;
      let gap = 0;
      let peak = i;
      for (let k = i; k < n; k++) {
        if (arr[k] >= rule.stay) {
          j = k;
          gap = 0;
          if (arr[k] > arr[peak]) peak = k;
        } else if (++gap > 1) break;
      }
      const frames = j - i + 1;
      if (frames >= rule.minFrames || arr[peak] >= rule.strong) {
        raw.push({ family, start: i * step, end: (j + 1) * step, peak: (peak + 0.5) * step, score: arr[peak] / 100 });
      }
      i = j + 1;
    }
  }

  // 2. Sons inhabituels : catégorie rare dans cette vidéo, nette et audible, hors parole dominante.
  const counts = new Map<number, number>();
  for (let i = 0; i < n; i++) if (track.other[i] >= 0 && track.otherScore[i] >= UNUSUAL_MIN) counts.set(track.other[i], (counts.get(track.other[i]) ?? 0) + 1);
  const unusual: SoundEvent[] = [];
  for (let i = 0; i < n; i++) {
    const label = track.other[i];
    if (label < 0 || track.otherScore[i] < UNUSUAL_MIN || at("speech", i) >= UNUSUAL_MAX_SPEECH || !audible(i)) continue;
    const c = counts.get(label) ?? 0;
    if (c / Math.max(1, n) > RARE_SHARE && c > 1) continue;
    const last = unusual[unusual.length - 1];
    if (last && last.label === track.labels[label] && i * step - last.end <= step) {
      last.end = (i + 1) * step;
      continue;
    }
    unusual.push({ family: "unusual", start: i * step, end: (i + 1) * step, peak: (i + 0.5) * step, score: track.otherScore[i] / 100, label: track.labels[label] });
  }
  // Plus de quelques apparitions : ce n'est plus inhabituel.
  const perLabel = new Map<string, number>();
  for (const e of unusual) perLabel.set(e.label!, (perLabel.get(e.label!) ?? 0) + 1);
  raw.push(...unusual.filter((e) => (perLabel.get(e.label!) ?? 0) <= RARE_MAX_EVENTS));

  // 3. Surprise au volume : hausse brutale, hors parole et hors musique (sinon chaque reprise de
  // parole après un silence compterait), seulement si le modèle n'a pas déjà reconnu ce son : une
  // explosion de jeu reste un bruit de jeu (sans valeur seule), elle ne devient pas une « surprise ».
  const recognized = raw.filter((e) => e.family !== "music");
  if (loudness?.db.length && n) {
    const db = loudness.db;
    const back = Math.round(2 / loudness.step);
    const audibleDb = db.filter((v) => v > -55).sort((a, b) => a - b);
    const median = audibleDb.length ? audibleDb[Math.floor(audibleDb.length / 2)] : -100;
    let lastJump = -Infinity;
    for (let k = back; k < db.length; k++) {
      const prev = db.slice(k - back, k).sort((a, b) => a - b)[Math.floor(back / 2)];
      // Hausse par rapport à un son déjà présent : un son qui démarre après un silence (début
      // d'enregistrement, reprise après une pause) n'est pas une surprise.
      if (prev <= -55 || db[k] - prev < JUMP_DB || db[k] < median + 6) continue;
      const time = k * loudness.step;
      const i = Math.floor(time / step);
      if (i >= n || time - lastJump < 3) continue;
      if (at("speech", i) >= 50 || at("music", i) >= 50) continue;
      if (recognized.some((e) => time >= e.start - 2 && time <= e.end + 1)) continue;
      lastJump = time;
      raw.push({ family: "surprise", start: time, end: time + loudness.step * 2, peak: time, score: 0.5, source: "volume" });
    }
  }

  // 4. Une seule fois chaque son : deux événements qui se superposent largement n'en font qu'un,
  // celui de la famille la plus forte (la musique, simple fond, reste à part).
  raw.sort((a, b) => PRIORITY.indexOf(a.family) - PRIORITY.indexOf(b.family) || a.start - b.start);
  const events: SoundEvent[] = [];
  for (const e of raw) {
    if (e.family !== "music") {
      const host = events.find((k) => k.family !== "music" && overlap(k, e) >= 0.5);
      if (host) {
        if (host.family !== e.family && !host.with?.includes(e.family)) host.with = [...(host.with ?? []), e.family];
        host.start = Math.min(host.start, e.start);
        host.end = Math.max(host.end, e.end);
        continue;
      }
    }
    events.push({ ...e });
  }
  for (const e of events) if (e.family !== "unusual" && (salience[e.family] ?? 1) === 0) e.ambient = true;
  events.sort((a, b) => a.start - b.start);
  return { events, coverage, salience, musicBed: (coverage.music ?? 0) > 0.5, step, frames: n };
}

/** Part du plus court des deux événements couverte par l'autre. */
const overlap = (a: { start: number; end: number }, b: { start: number; end: number }) =>
  Math.max(0, Math.min(a.end, b.end) - Math.max(a.start, b.start)) / Math.max(0.01, Math.min(a.end - a.start, b.end - b.start));

// ---------- Lecture d'un passage avec sa transcription ----------

export interface SoundCue {
  family: SoundFamily;
  /** Instant du plus fort, depuis le début du passage (s). */
  at: number;
  /** Suivi d'une réaction (paroles, ou rire, cri, acclamation juste après). */
  reaction: boolean;
  /** Juste après une phrase (rire ou applaudissements sur une chute). */
  afterSpeech: boolean;
  label?: string;
  points: number;
}

export interface SoundSignal {
  cues: SoundCue[];
  /** Part du passage avec de la musique (0 à 1). */
  musicShare: number;
  /** Points d'intérêt pour le préclassement (0 à 20). */
  interest: number;
  /** Points ajoutés à la note sur 100 (0 à 6). */
  bonus: number;
}

/** Points de base, et en plus avec une réaction, après une phrase, ou dès l'ouverture du clip. */
const POINTS: Record<SoundFamily, { base: number; reaction: number; afterSpeech: number; opening: number }> = {
  cheering: { base: 9, reaction: 2, afterSpeech: 1, opening: 0 },
  applause: { base: 7, reaction: 0, afterSpeech: 2, opening: 0 },
  laughter: { base: 6, reaction: 4, afterSpeech: 2, opening: 0 },
  scream: { base: 3, reaction: 4, afterSpeech: 0, opening: 1 },
  surprise: { base: 4, reaction: 2, afterSpeech: 0, opening: 3 },
  unusual: { base: 2, reaction: 3, afterSpeech: 0, opening: 1 },
  // Bruit de jeu isolé : rien. Suivi d'une réaction : une action qui fait réagir.
  game: { base: 0, reaction: 5, afterSpeech: 0, opening: 0 },
  crowd: { base: 2, reaction: 0, afterSpeech: 0, opening: 0 },
  music: { base: 0, reaction: 0, afterSpeech: 0, opening: 0 },
};
const MAX_INTEREST = 20;
const MAX_BONUS = 6;
/** Fenêtre de réaction après la fin d'un son (s). */
const REACTION_SECONDS = 3;
const HUMAN: SoundFamily[] = ["laughter", "scream", "cheering", "applause"];

/** Premier mot qui commence à `t` ou après. */
function firstWordAt(words: TranscriptWord[], t: number): number {
  let lo = 0;
  let hi = words.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (words[mid].start < t) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Événements dont le plus fort tombe dans [start, end[ : chacun appartient à un seul passage voisin. */
function eventsBetween(events: SoundEvent[], start: number, end: number): SoundEvent[] {
  return events.filter((e) => e.peak >= start && e.peak < end);
}

/**
 * Signaux sonores d'un passage [start, end] : événements entendus (une fois chacun), combinés à la
 * transcription. null si la vidéo n'a pas de piste sonore (modèle indisponible).
 */
export function soundSignal(
  track: SoundTrack | undefined,
  words: TranscriptWord[],
  start: number,
  end: number,
  loudness?: Loudness,
): SoundSignal | null {
  if (!track || !validTrack(track)) return null;
  const a = analyzeSounds(track, loudness);
  const inside = eventsBetween(a.events, start, end);
  const cues: SoundCue[] = [];
  for (const e of inside) {
    if (e.family === "music") continue;
    const after = firstWordAt(words, e.end - 0.5);
    let wordsAfter = 0;
    for (let k = after; k < words.length && words[k].start <= e.end + REACTION_SECONDS; k++) wordsAfter++;
    const humanAfter = a.events.some(
      (o) => o !== e && HUMAN.includes(o.family) && o.start >= e.start + 0.5 && o.start <= e.end + REACTION_SECONDS,
    );
    const reaction = wordsAfter >= 2 || (e.family !== "laughter" && humanAfter);
    const before = firstWordAt(words, e.start) - 1;
    const afterSpeech = before >= 0 && words[before].end >= e.start - 1.5 && words[before].end <= e.start + 0.5;
    const p = POINTS[e.family];
    // Surprise repérée au volume seul : le volume est déjà compté (pics d'intensité) ; seuls la
    // position dès l'ouverture et une réaction s'y ajoutent (jamais deux fois le même son).
    const base = e.source === "volume" ? 0 : p.base;
    let points = base + (reaction ? p.reaction : 0) + (afterSpeech ? p.afterSpeech : 0) + (e.peak - start <= 3 ? p.opening : 0);
    // Applaudissements dès la première seconde : la fin du moment précédent, pas celui-ci.
    if (e.family === "applause" && e.start <= start + 1) points -= 3;
    points *= e.ambient ? 0 : (a.salience[e.family] ?? 1);
    cues.push({ family: e.family, at: Math.max(0, e.peak - start), reaction, afterSpeech, ...(e.label ? { label: e.label } : {}), points });
  }
  // Une famille : son meilleur événement compte entièrement, les deux suivants pour 30 %.
  let interest = 0;
  const byFamily = new Map<SoundFamily, number[]>();
  for (const c of cues) byFamily.set(c.family, [...(byFamily.get(c.family) ?? []), c.points]);
  for (const pts of byFamily.values()) {
    pts.sort((x, y) => y - x);
    interest += pts[0] + 0.3 * (pts[1] ?? 0) + 0.3 * (pts[2] ?? 0);
  }
  interest = Math.round(Math.min(MAX_INTEREST, Math.max(0, interest)));

  // Musique : part du passage (fond musical permanent de la vidéo : sans intérêt, non signalé).
  let musicShare = 0;
  const music = track.families.music;
  if (music && !a.musicBed) {
    const from = Math.max(0, Math.floor(start / track.step));
    const to = Math.min(music.length, Math.ceil(end / track.step));
    if (to > from) musicShare = music.slice(from, to).filter((v) => v >= RULES.music.stay).length / (to - from);
  }
  return { cues, musicShare, interest, bonus: Math.min(MAX_BONUS, Math.round(interest / 3)) };
}

// ---------- Textes (enregistrés en français avec l'analyse ; traduits à l'affichage) ----------

const NAMES: Record<SoundFamily, string> = {
  laughter: "rires",
  applause: "applaudissements",
  cheering: "acclamations",
  scream: "cris",
  surprise: "surprise sonore",
  game: "bruits de jeu",
  music: "musique",
  crowd: "bruit de foule",
  unusual: "son inhabituel",
};
/** « suivi(e)(s) » accordé au nom. */
const FOLLOWED: Record<SoundFamily, string> = {
  laughter: "suivis",
  applause: "suivis",
  cheering: "suivies",
  scream: "suivis",
  surprise: "suivie",
  game: "suivis",
  music: "suivie",
  crowd: "suivi",
  unusual: "suivi",
};

/**
 * Résumé lisible, une ligne par famille (la plus marquante d'abord). Envoyé à l'IA avec les
 * mesures du passage (indices) et affiché dans « Pourquoi cette note ? ».
 */
export function describeSounds(s: SoundSignal | null): string[] {
  if (!s) return [];
  const best = new Map<SoundFamily, SoundCue>();
  for (const c of s.cues) {
    const b = best.get(c.family);
    if (!b || c.points > b.points || (c.points === b.points && c.reaction && !b.reaction)) best.set(c.family, c);
  }
  const lines = [...best.values()]
    .filter((c) => c.family !== "game" || c.reaction)
    .sort((x, y) => y.points - x.points || PRIORITY.indexOf(x.family) - PRIORITY.indexOf(y.family))
    .slice(0, 3)
    .map((c) => {
      let text = NAMES[c.family];
      if (c.family === "unusual" && c.label) text += ` (${c.label.replace(/[«»"]/g, "").slice(0, 30)})`;
      if (c.family === "surprise" && c.at <= 3) text += " dès le début";
      if (c.reaction) text += ` ${FOLLOWED[c.family]} d'une réaction`;
      else if (c.afterSpeech) text += " après une phrase";
      return text;
    });
  if (s.musicShare >= 0.4) lines.push(`musique ${Math.round(s.musicShare * 100)} %`);
  return lines;
}

/** Nom affiché d'une famille (français, enregistré). */
export function familyName(f: SoundFamily): string {
  return NAMES[f];
}

// ---------- Sélection au son (vidéo sans parole) ----------

/** Poids d'un événement dans la sélection au son, en « dB au-dessus du niveau habituel » par pas. */
const SOUND_WEIGHT: Record<SoundFamily, number> = {
  cheering: 8,
  applause: 6,
  laughter: 6,
  scream: 5,
  surprise: 5,
  unusual: 3,
  crowd: 1.5,
  game: 0,
  music: 0,
};

/** Bruit de jeu sans réaction : son intensité ne compte que pour moitié (pas un moment fort à lui seul). */
const GAME_ALONE_DAMP = 0.5;

/**
 * Pour la sélection au son : intensité ajoutée à chaque pas de volume (`step` s) par les sons
 * reconnus, coefficient appliqué au volume (bruit de jeu sans réaction : moitié), et l'événement le
 * plus marquant de chaque pas. Les surprises repérées au volume seul n'ajoutent rien (le volume est
 * déjà compté). Vide sans piste sonore.
 */
export function soundBoost(
  track: SoundTrack | undefined,
  loudness: Loudness | undefined,
  steps: number,
  step: number,
): { boost: number[]; damp: number[]; top: (SoundEvent | null)[] } | null {
  if (!track || !validTrack(track)) return null;
  const a = analyzeSounds(track, loudness);
  const boost = new Array<number>(steps).fill(0);
  const damp = new Array<number>(steps).fill(1);
  const top = new Array<SoundEvent | null>(steps).fill(null);
  const best = new Array<number>(steps).fill(0);
  for (const e of a.events) {
    if (e.source === "volume") continue;
    let w = SOUND_WEIGHT[e.family];
    if (e.family === "game") {
      const reacted = a.events.some((o) => HUMAN.includes(o.family) && o.start >= e.start + 0.5 && o.start <= e.end + REACTION_SECONDS);
      if (!reacted) {
        for (let k = Math.max(0, Math.floor(e.start / step)); k < Math.min(steps, Math.ceil(e.end / step)); k++) damp[k] = GAME_ALONE_DAMP;
      }
      w = reacted && !e.ambient ? 4 : 0;
    }
    if (e.ambient) continue;
    w *= (a.salience[e.family] ?? 1) * Math.min(1, 0.5 + e.score);
    if (w <= 0) continue;
    const from = Math.max(0, Math.floor(e.start / step));
    const to = Math.min(steps, Math.ceil(e.end / step));
    for (let k = from; k < to; k++) {
      boost[k] += w;
      if (w > best[k]) {
        best[k] = w;
        top[k] = e;
      }
    }
  }
  return { boost, damp, top };
}
