/**
 * Choix des coupes d'un clip : quelles pauses raccourcir (et de combien), quelles hésitations
 * retirer — d'après le son ET le texte, en respectant le rythme de la personne.
 *
 * Principes :
 * 1. On ne supprime pas les silences : on raccourcit les pauses trop longues. Ce qui reste dépend
 *    de la place de la pause (entre deux mots, après une virgule, entre deux phrases, phrase en
 *    suspens, pause expressive), du rythme habituel de la personne (pauses, débit) et du réglage
 *    (léger, équilibré, intensif). Une pause naturelle n'est pas touchée.
 * 2. La parole est délimitée par le son (pas par les instants de la transcription, qui peuvent se
 *    tromper de 0,1 à 0,3 s) ; une marge est toujours gardée autour des mots (attaque, consonne
 *    finale, résonance), plus grande si l'enregistrement est bruyant.
 * 3. Les respirations sont gardées entières (réglage), jamais coupées en deux.
 * 4. Une hésitation n'est retirée que si le texte ET le son le confirment, et si elle est séparée
 *    des mots voisins par un vrai moment calme (sinon on couperait dans un mot).
 * 5. Chaque coupe passe le contrôle qualité (lib/speech/quality.ts) ; en cas de doute, on garde.
 * 6. Prises ratées (lib/speech/retakes.ts) : le texte dit ce qui ressemble à une phrase
 *    recommencée ; le son vérifie que la tentative se détache (calme avant elle et avant la
 *    reprise), qu'il reste une vraie pause, que la respiration avant la reprise est gardée et que
 *    le raccord ne s'entend pas. Les certaines sont coupées, les autres seulement proposées ;
 *    toutes restent annulables (Tighten.retakeChoices).
 *
 * Sans le son (lecture impossible), repli très prudent d'après la transcription seule : seules les
 * longues pauses sont raccourcies, avec de larges marges, et aucune hésitation n'est retirée.
 *
 * Fonctions pures (tests/speech.test.ts, tests/tighten.test.ts).
 */
import type { Cut, Retake, TightenSettings } from "../edit-plan";
import type { Loudness } from "../video/loudness";
import { frameAt, timeOf, type AudioAnalysis, type SoundEvent } from "./acoustics";
import { median } from "./dsp";
import { bare, findHesitations, hesitationClass, isFillerWord, pauseContext, syllables, type PauseContext, type TextWord } from "./hesitations";
import { checkCut, type Pcm } from "./quality";
import { findRetakes, RETAKE_POSSIBLE, RETAKE_SURE, type RetakeCandidate } from "./retakes";

export const DEFAULT_TIGHTEN_SETTINGS: TightenSettings = {
  mode: "balanced",
  breaths: true,
  expressive: true,
  hesitations: "clear",
  retakes: true,
};

/** Réglages complets (valeurs par défaut pour ce qui manque ou est invalide). */
export function normalizeSettings(s?: Partial<TightenSettings> | null): TightenSettings {
  const d = DEFAULT_TIGHTEN_SETTINGS;
  return {
    mode: s?.mode === "light" || s?.mode === "strong" || s?.mode === "balanced" ? s.mode : d.mode,
    breaths: typeof s?.breaths === "boolean" ? s.breaths : d.breaths,
    expressive: typeof s?.expressive === "boolean" ? s.expressive : d.expressive,
    hesitations: s?.hesitations === "keep" || s?.hesitations === "all" || s?.hesitations === "clear" ? s.hesitations : d.hesitations,
    retakes: typeof s?.retakes === "boolean" ? s.retakes : d.retakes,
  };
}

/** Paramètres de chaque réglage. */
const MODES = {
  light: { scale: 1.35, compress: 0.5, max: 1.3, maxExpressive: 2.0, minRemoval: 0.3, head: 0.45, tail: 0.6, share: 0.2 },
  balanced: { scale: 1, compress: 0.25, max: 0.95, maxExpressive: 1.4, minRemoval: 0.18, head: 0.3, tail: 0.45, share: 0.3 },
  strong: { scale: 0.72, compress: 0.08, max: 0.6, maxExpressive: 0.9, minRemoval: 0.12, head: 0.2, tail: 0.32, share: 0.45 },
} as const;

/** Pause gardée selon sa place (réglage équilibré, débit moyen), en secondes. */
const TARGET: Record<PauseContext | "expressive", number> = {
  word: 0.16,
  clause: 0.3,
  sentence: 0.46,
  question: 0.5,
  suspension: 0.7,
  expressive: 0.8,
};

/** Pause habituelle d'un débit moyen, et débit moyen (syllabes par seconde de parole). */
const REFERENCE_PAUSE = 0.32;
const REFERENCE_RATE = 5.5;
/** Marges gardées autour de la parole (enregistrement propre). */
const TAIL_GUARD = 0.06;
const HEAD_GUARD = 0.04;
/** Morceau de calme le plus court qui vaille une coupe à part. */
const MIN_PIECE = 0.06;
/** Le clip garde au moins ceci (ou sa durée, s'il est plus court). */
const MIN_KEEP_SECONDS = 15;

export interface PlanReport {
  basis: "audio" | "text";
  /** Pauses examinées, et combien ont été raccourcies. */
  pauses: number;
  shortened: number;
  /** Hésitations retirées / repérées mais gardées (avec la raison). */
  removed: { at: number; kind: "filler" | "repeat" | "false-start"; reason: string }[];
  kept: { at: number; reason: string }[];
  breathsKept: number;
  /** Coupes envisagées puis annulées par le contrôle qualité. */
  rejected: { at: number; reason: string }[];
  /** Facteur de rythme de la personne (1 = moyen ; plus grand = plus posé). */
  rhythm: number;
  /** Répétitions examinées : proposées (prise ratée, possible) ou gardées (avec la raison). */
  retakes: { at: number; verdict: string; reason: string }[];
}

export interface PlanOptions {
  /** Transcription de la vidéo (seuls les mots autour du clip comptent). */
  words: readonly TextWord[];
  start: number;
  end: number;
  settings?: Partial<TightenSettings> | null;
  /** Analyse du son du clip (lib/speech/acoustics.ts) ; absente : repli d'après le texte. */
  audio?: AudioAnalysis | null;
  /** Son du clip, pour écouter chaque raccord avant de le garder. */
  pcm?: Pcm | null;
  /** Volume grossier de la vidéo (repli sans le son). */
  loudness?: Loudness;
}

export interface Plan {
  cuts: Cut[];
  /** Prises ratées vérifiées par le son (coupes proposées, en plus de `cuts`). */
  retakes: Retake[];
  report: PlanReport;
}

const round = (t: number) => Math.round(t * 1000) / 1000;
const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/** Coupes d'un clip (triées, sans chevauchement, à l'intérieur de [start, end]). */
export function planCuts(o: PlanOptions): Plan {
  const settings = normalizeSettings(o.settings);
  const words = o.words.filter((w) => w.end > o.start - 3 && w.start < o.end + 3).slice().sort((a, b) => a.start - b.start);
  if (o.audio) return planWithAudio(o, settings, words, o.audio);
  return planFromText(o, settings, words);
}

// ---------------------------------------------------------------------------------------------
// Avec le son
// ---------------------------------------------------------------------------------------------

type Role = "speech" | "remove" | "island" | "free";

interface Region {
  /** Bornes : fin de la parole d'avant, début de la parole d'après (ou bord du clip). */
  r0: number;
  r1: number;
  before: SoundEvent | null;
  after: SoundEvent | null;
}

function planWithAudio(o: PlanOptions, settings: TightenSettings, words: TextWord[], a: AudioAnalysis): Plan {
  const M = MODES[settings.mode];
  const report: PlanReport = { basis: "audio", pauses: 0, shortened: 0, removed: [], kept: [], breathsKept: 0, rejected: [], rhythm: 1, retakes: [] };
  const { start, end } = o;
  const f = a.frames;
  const k0 = frameAt(a, start);
  const k1 = Math.min(f.count, frameAt(a, end - 1e-6) + 1);
  const events = a.events.filter((e) => e.end > start && e.start < end);
  const speechEvents = events.filter((e) => e.kind === "speech");
  if (!speechEvents.length) return { cuts: [], retakes: [], report };

  // Marges autour de la parole : plus grandes si le bruit masque les débuts et fins de mots.
  const noisy = 1 + clamp((28 - a.snr) / 20, 0, 0.8);
  const tailGuard = TAIL_GUARD * noisy;
  const headGuard = HEAD_GUARD * noisy;

  // ---------- 1. Mots ↔ sons : à quel son appartient chaque mot ----------
  const home = new Map<TextWord, SoundEvent>();
  for (const w of words) {
    let best: SoundEvent | null = null;
    let bestOverlap = 0;
    const ws = w.start;
    const we = Math.max(w.start + 0.05, Math.min(w.end, w.start + 0.35));
    for (const e of speechEvents) {
      const ov = Math.min(we, e.end) - Math.max(ws, e.start);
      if (ov > bestOverlap) {
        bestOverlap = ov;
        best = e;
      }
    }
    if (!best) {
      // Mot hors de tout son (instants décalés) : le son de parole le plus proche, à 150 ms près.
      let d = 0.15;
      for (const e of speechEvents) {
        const dist = Math.max(e.start - w.end, w.start - e.end, 0);
        if (dist <= d) {
          d = dist;
          best = e;
        }
      }
    }
    if (best) home.set(w, best);
  }
  const claimants = new Map<SoundEvent, TextWord[]>();
  for (const [w, e] of home) claimants.set(e, [...(claimants.get(e) ?? []), w]);

  // ---------- 2. Rôle de chaque son ----------
  const role = new Map<SoundEvent, Role>();
  const why = new Map<SoundEvent, { kind: "filler" | "repeat" | "false-start"; reason: string }>();
  for (const e of events) {
    role.set(e, e.kind === "speech" ? "speech" : e.kind === "breath" ? (settings.breaths ? "island" : "remove") : e.kind === "noise" ? "island" : "free");
    if (e.kind === "breath") why.set(e, { kind: "filler", reason: "respiration" });
  }
  const firstIn = words.findIndex((w) => w.end > start);
  const lastIn = words.length - 1 - [...words].reverse().findIndex((w) => w.start < end);
  const decisions = firstIn >= 0 ? findHesitations(words, settings.hesitations, firstIn, lastIn + 1) : [];
  for (const d of decisions) {
    const w = words[d.index];
    const e = home.get(w);
    if (!d.remove) {
      report.kept.push({ at: round(w.start), reason: d.reason });
      continue;
    }
    if (!e || e.start < start || e.end > end) {
      report.kept.push({ at: round(w.start), reason: "son introuvable : gardé" });
      continue;
    }
    const others = (claimants.get(e) ?? []).filter((x) => x !== w && !(d.kind === "filler" && isFillerWord(x.text)));
    const maxLength = d.kind === "filler" ? 1.4 : 0.8;
    if (others.length) {
      report.kept.push({ at: round(w.start), reason: "collé à un autre mot : gardé" });
      continue;
    }
    if (e.end - e.start > maxLength) {
      report.kept.push({ at: round(w.start), reason: "son trop long pour une hésitation : gardé" });
      continue;
    }
    role.set(e, "remove");
    why.set(e, { kind: d.kind, reason: d.reason });
  }
  // Son voisé bref et faible, à l'écart de la parole, qu'aucun mot n'explique : bruit de fond
  // (écho, voix lointaine, résidu), traité comme le silence qui l'entoure.
  const faint = (e: SoundEvent) => !claimants.has(e) && e.end - e.start < 0.25 && e.peakDb < a.voiceDb - 15 && e.filler < 0.4;
  const substantial = speechEvents.filter((e) => !faint(e));
  for (const e of speechEvents) {
    if (!faint(e) || role.get(e) !== "speech") continue;
    const isolated = substantial.every((o) => o.end <= e.start - 0.1 || o.start >= e.end + 0.1);
    if (isolated) role.set(e, "free");
  }
  // Hésitations que la transcription a ignorées (fréquent) : voyelle tenue sans mot attribué, au
  // milieu d'un passage parlé et transcrit (une interjection isolée, « Non. » en réponse, reste).
  if (settings.hesitations !== "keep") {
    const threshold = settings.hesitations === "all" ? 0.4 : 0.6;
    const claimed = speechEvents.filter((e) => claimants.has(e));
    for (const e of speechEvents) {
      if (role.get(e) !== "speech" || claimants.has(e) || e.start < start || e.end > end) continue;
      if (e.filler < threshold || e.end - e.start < 0.2) continue;
      const speechBefore = claimed.some((o) => o.end <= e.start && e.start - o.end <= 2);
      const speechAfter = claimed.some((o) => o.start >= e.end && o.start - e.end <= 2);
      const transcribedAround = words.some((w) => w.end <= e.start + 0.05 && e.start - w.end <= 1.5) && words.some((w) => w.start >= e.end - 0.05 && w.start - e.end <= 1.5);
      if (!speechBefore || !speechAfter || !transcribedAround) {
        report.kept.push({ at: round(e.start), reason: "son isolé ou passage non transcrit : gardé" });
        continue;
      }
      role.set(e, "remove");
      why.set(e, { kind: "filler", reason: "hésitation entendue (« euh » non transcrit)" });
    }
  }

  // ---------- 3. Rythme de la personne ----------
  const kept = speechEvents.filter((e) => role.get(e) === "speech");
  const natural: number[] = [];
  for (let i = 0; i + 1 < kept.length; i++) {
    const gap = kept[i + 1].start - kept[i].end;
    const between = events.some((e) => role.get(e) === "remove" && e.start >= kept[i].end && e.end <= kept[i + 1].start);
    if (!between && gap >= 0.08 && gap <= 1.2) natural.push(gap);
  }
  const pauseFactor = natural.length >= 3 ? clamp(Math.sqrt(median(natural) / REFERENCE_PAUSE), 0.85, 1.35) : 1;
  const speechTime = kept.reduce((s, e) => s + Math.max(0, Math.min(end, e.end) - Math.max(start, e.start)), 0);
  const syl = words.filter((w) => w.start >= start && w.end <= end && !isFillerWord(w.text)).reduce((s, w) => s + syllables(w.text), 0);
  const rate = speechTime > 2 && syl > 8 ? syl / speechTime : REFERENCE_RATE;
  const rateFactor = clamp((REFERENCE_RATE / rate) ** 0.35, 0.88, 1.15);
  const rhythm = clamp(pauseFactor * rateFactor, 0.8, 1.45);
  report.rhythm = Math.round(rhythm * 100) / 100;

  // ---------- 4. Régions entre deux paroles gardées ----------
  const regions: Region[] = [];
  if (kept.length === 0) return { cuts: [], retakes: [], report };
  regions.push({ r0: start, r1: Math.max(start, kept[0].start), before: null, after: kept[0] });
  for (let i = 0; i + 1 < kept.length; i++) regions.push({ r0: kept[i].end, r1: kept[i + 1].start, before: kept[i], after: kept[i + 1] });
  regions.push({ r0: Math.min(end, kept[kept.length - 1].end), r1: end, before: kept[kept.length - 1], after: null });

  // Début de phrase habituel de la personne (pour repérer une phrase lancée plus fort).
  const onsets = kept.filter((e) => e.end - e.start >= 0.4).map((e) => e.onsetDb);
  const usualOnset = onsets.length >= 3 ? median(onsets) : Infinity;
  const cuts: Cut[] = [];
  const minRemoval = M.minRemoval;
  // Trames protégées : parole gardée et sons gardés (îlots).
  const guarded = new Uint8Array(f.count);
  for (const e of events) {
    const r = role.get(e);
    if (r === "speech" || r === "island") for (let k = e.from; k < e.to; k++) guarded[k] = 1;
  }

  for (const region of regions) {
    const { r0, r1, before, after } = region;
    if (r1 - r0 < 0.05) continue;
    const ka = clamp(frameAt(a, r0), k0, k1);
    const kb = clamp(Math.round((r1 - f.t0) / f.hop), k0, k1);
    if (kb - ka < 3) continue;
    const inner = Boolean(before && after);
    if (inner) report.pauses++;
    // État de chaque trame : M (à garder), R (à retirer : hésitation), F (calme, au choix).
    const n = kb - ka;
    const state = new Uint8Array(n); // 0 = F, 1 = M, 2 = R
    const F = 0;
    const KEEP = 1;
    const R = 2;
    const mark = (from: number, to: number, s: number) => {
      for (let k = Math.max(ka, from); k < Math.min(kb, to); k++) state[k - ka] = s;
    };
    const toFrame = (t: number) => Math.round((t - f.t0) / f.hop);
    // Parole voisine : marges.
    if (before) mark(ka, toFrame(r0 + tailGuard), KEEP);
    if (after) mark(toFrame(r1 - headGuard), kb, KEEP);
    // Sons de la région.
    const contents = events.filter((e) => e !== before && e !== after && e.end > r0 && e.start < r1 && role.get(e) !== "speech");
    // Paroles non attribuées gardées (mot non transcrit, rire…) : protégées comme de la parole.
    const protectedSpeech = events.filter((e) => e.kind === "speech" && role.get(e) === "speech" && e !== before && e !== after && e.end > r0 && e.start < r1);
    for (const e of protectedSpeech) mark(toFrame(e.start - headGuard), toFrame(e.end + tailGuard), KEEP);
    const removable: SoundEvent[] = [];
    for (const e of contents) {
      const r = role.get(e);
      if (r === "island") {
        const pad = e.kind === "breath" ? [0.04, 0.08] : [0.03, 0.03];
        mark(toFrame(e.start - pad[0]), toFrame(e.end + pad[1]), KEEP);
        if (e.kind === "breath") report.breathsKept++;
      } else if (r === "remove") {
        removable.push(e);
      }
      // free (petit bruit isolé) : traité comme du calme, mais jamais un bord de coupe.
    }
    // Une hésitation n'est retirable que s'il y a du calme de chaque côté (2 trames au moins).
    for (const e of removable) {
      const ea = clamp(frameAt(a, e.start), ka, kb);
      const eb = clamp(Math.ceil((e.end - f.t0) / f.hop - 1e-6), ka, kb);
      // Calme de chaque côté : la marge gardée près de la parole voisine, plus au moins une trame
      // calme à retirer pour y placer le raccord (la trame qui touche le son n'est jamais « calme »).
      const quietSide = (from: number, step: number) => {
        let k = from;
        if (k >= ka && k < kb && state[k - ka] !== R && !a.quiet[k]) k += step;
        let q = 0;
        let free = 0;
        for (; k >= ka && k < kb && state[k - ka] !== R && a.quiet[k]; k += step) {
          q++;
          if (state[k - ka] === F) free++;
        }
        return { q, free };
      };
      const sb = quietSide(ea - 1, -1);
      const sa = quietSide(eb, 1);
      const okBefore = sb.free >= 1 && sb.q >= 2;
      const okAfter = sa.free >= 1 && sa.q >= 2;
      const info = why.get(e);
      if (okBefore && okAfter) {
        mark(ea, eb, R);
      } else {
        // Gardée : traitée comme de la parole (avec ses marges).
        mark(toFrame(e.start - headGuard), toFrame(e.end + tailGuard), KEEP);
        if (info && e.kind !== "breath") report.kept.push({ at: round(e.start), reason: "hésitation collée aux mots : gardée" });
        if (e.kind === "breath") report.breathsKept++;
      }
    }
    // Contexte de la pause : ce qu'il faudrait garder sans hésitation.
    const P = r1 - r0;
    let T = 0;
    let cap = Infinity;
    if (before && after) {
      const prevWord = nearestWordBefore(words, r0);
      let ctx: PauseContext | "expressive" = pauseContext(prevWord?.text);
      // Phrase en suspens, pause avant une phrase lancée plus fort, question suivie d'un long
      // silence : pause expressive (gardée plus longue).
      const emphatic = P >= 0.6 && after.onsetDb >= usualOnset + 5;
      const rhetorical = ctx === "question" && P >= 1;
      if (settings.expressive && (ctx === "suspension" || emphatic || rhetorical)) ctx = "expressive";
      else if (!settings.expressive && ctx === "suspension") ctx = "sentence";
      T = TARGET[ctx] * M.scale * rhythm;
      cap = (ctx === "expressive" ? M.maxExpressive : M.max) * rhythm;
    }
    // Les trames calmes juste à côté d'une hésitation restent retirables (bords de coupe).
    const reserved = new Uint8Array(n);
    const reserve = () => {
      reserved.fill(0);
      for (let i = 0; i < n; i++) {
        if (state[i] !== R) continue;
        for (let d = 1; d <= 2; d++) {
          if (i - d >= 0 && state[i - d] === F) reserved[i - d] = 1;
          if (i + d < n && state[i + d] === F) reserved[i + d] = 1;
        }
      }
    };
    reserve();
    let hasRemoval = state.some((s) => s === R);
    if (hasRemoval && before && after) {
      // Retirer l'hésitation ne doit pas coller deux phrases : il faut assez de calme pour garder
      // au moins la moitié de la pause normale, sinon l'hésitation reste.
      let possible = 0;
      for (let i = 0; i < n; i++) if (state[i] === KEEP || (state[i] === F && !reserved[i])) possible++;
      if (possible * f.hop < Math.max(0.1, 0.4 * T)) {
        for (const e of removable) {
          if (!(e.end > r0 && e.start < r1)) continue;
          mark(toFrame(e.start - headGuard), toFrame(e.end + tailGuard), KEEP);
          if (e.kind !== "breath") report.kept.push({ at: round(e.start), reason: "pas assez de pause autour : gardée (sinon les phrases se colleraient)" });
        }
        hasRemoval = state.some((s) => s === R);
        reserve();
      }
    }

    // Durée à garder dans la région.
    let keepTarget: number;
    if (!before) keepTarget = M.head * Math.sqrt(rhythm);
    else if (!after) keepTarget = M.tail * Math.sqrt(rhythm);
    else {
      // Hésitation retirée : la pause qui reste est celle qu'on aurait sans hésiter.
      keepTarget = hasRemoval ? T : Math.min(cap, T + M.compress * Math.max(0, P - T));
      keepTarget = Math.max(keepTarget, Math.max(0.12, tailGuard + headGuard + 0.02));
    }
    const mandatory = state.reduce((s, v) => s + (v === KEEP ? 1 : 0), 0) * f.hop;
    if (!hasRemoval && P - Math.max(keepTarget, mandatory) < minRemoval) continue;

    // On complète ce qui est gardé : après la parole d'avant (55 %), avant la parole d'après (45 %),
    // en ne traversant jamais une hésitation à retirer.
    let extra = Math.round((keepTarget - mandatory) / f.hop);
    const keep = new Uint8Array(n);
    for (let i = 0; i < n; i++) keep[i] = state[i] === KEEP ? 1 : 0;
    const growable = (i: number) => i >= 0 && i < n && !keep[i] && state[i] === F && !reserved[i];
    // Fronts de croissance : après chaque bloc gardé (vers la droite) et avant (vers la gauche).
    if (extra > 0) {
      const leftAnchor = before ? lastKeepOfFirstBlock(keep) : -1;
      const rightAnchor = after ? firstKeepOfLastBlock(keep) : n;
      let fwd = leftAnchor + 1;
      let back = rightAnchor - 1;
      let wantFwd = before ? Math.round(extra * (after ? 0.55 : 1)) : 0;
      let wantBack = extra - wantFwd;
      while (wantFwd > 0 && growable(fwd)) {
        keep[fwd++] = 1;
        wantFwd--;
      }
      while (wantBack > 0 && growable(back)) {
        keep[back--] = 1;
        wantBack--;
      }
      // Bloqué d'un côté : le reste va de l'autre.
      let rest = wantFwd + wantBack;
      while (rest > 0 && growable(back) && after) {
        keep[back--] = 1;
        rest--;
      }
      while (rest > 0 && growable(fwd) && before) {
        keep[fwd++] = 1;
        rest--;
      }
      // Toujours pas assez (îlots au milieu) : autour des îlots.
      for (let i = 0; i < n && rest > 0; i++) {
        if (keep[i] && growable(i + 1)) {
          keep[i + 1] = 1;
          rest--;
        }
      }
      extra = rest;
    }
    // Parties retirées : suites de trames non gardées.
    const runs: [number, number][] = [];
    for (let i = 0; i < n; ) {
      if (keep[i]) {
        i++;
        continue;
      }
      let j = i;
      while (j < n && !keep[j]) j++;
      runs.push([i, j]);
      i = j;
    }
    let shortenedHere = false;
    for (const [i, j] of runs) {
      const hasR = state.subarray(i, j).some((s) => s === R);
      let from = ka + i;
      let to = ka + j;
      const atStart = from === ka && !before;
      const atEnd = to === kb && !after;
      // Bords : de part et d'autre du raccord, des trames calmes (pas un petit bruit), sinon on
      // garde un peu plus de pause.
      const calm = (k: number) => k < 0 || k >= f.count || a.quiet[k] === 1;
      if (!atStart) while (from < to && state[from - ka] !== R && !(calm(from) && calm(from - 1))) from++;
      if (!atEnd) while (to > from && state[to - 1 - ka] !== R && !(calm(to - 1) && calm(to))) to--;
      if (to - from < Math.round(MIN_PIECE / f.hop)) continue;
      if (!hasR && (to - from) * f.hop < minRemoval && !atStart && !atEnd) continue;
      const allowed = (k: number) => k >= from && k < to && (a.quiet[k] === 1 || state[k - ka] === R || (state[k - ka] === F && !guarded[k]));
      // Le raccord est écouté ; s'il s'entend, on essaie de le décaler de quelques centièmes.
      let verdict: ReturnType<typeof checkCut> | null = null;
      let cut = { start: start, end: end };
      const shifts = [0, 1, -1, 2, -2, 3];
      search: for (const ds of atStart ? [0] : shifts) {
        for (const de of atEnd ? [0] : shifts) {
          const s0 = from + ds;
          const e0 = to + de;
          if (e0 - s0 < Math.round(MIN_PIECE / f.hop) || s0 < ka || e0 > kb) continue;
          if (state.subarray(Math.max(0, s0 - ka), e0 - ka).some((v) => v === KEEP)) continue;
          if (hasR && (state[s0 - ka] === R || state[e0 - 1 - ka] === R)) continue;
          if (hasR && state.subarray(i, j).some((v, x) => v === R && (ka + i + x < s0 || ka + i + x >= e0))) continue;
          const candidate = { start: atStart ? start : timeOf(a, s0), end: atEnd ? end : timeOf(a, e0) };
          const allowedHere = (k: number) => k >= s0 && k < e0 && (allowed(k) || (k >= from - 3 && k < to + 3 && a.quiet[k] === 1));
          const v = checkCut(a, atStart || atEnd ? null : o.pcm ?? null, candidate, allowedHere);
          verdict ??= v;
          if (v.ok) {
            verdict = v;
            cut = candidate;
            break search;
          }
        }
      }
      if (!verdict || !verdict.ok) {
        report.rejected.push({ at: round(timeOf(a, from)), reason: verdict && !verdict.ok ? verdict.reason : "aucun raccord possible" });
        continue;
      }
      const removedHere = events.filter((e) => role.get(e) === "remove" && e.start >= verdict.cut.start - 1e-6 && e.end <= verdict.cut.end + 1e-6);
      const hesitation = removedHere.find((e) => e.kind !== "breath");
      for (const e of removedHere) {
        const info = why.get(e);
        if (info && e.kind !== "breath") report.removed.push({ at: round(e.start), kind: info.kind, reason: info.reason });
      }
      cuts.push({
        start: round(verdict.cut.start),
        end: verdict.cut.end,
        kind: hesitation ? "filler" : "silence",
        fade: verdict.cut.fade,
        ...(verdict.cut.corr ? { corr: verdict.cut.corr } : {}),
      });
      if (!hesitation) shortenedHere = true;
    }
    if (inner && shortenedHere) report.shortened++;
  }

  const budgeted = withinBudget(cuts, start, end, M.share, a, o.pcm ?? null, report);
  const retakes = settings.retakes && firstIn >= 0
    ? planRetakes({ o, settings, words, a, home, claimants, speechEvents, tailGuard, headGuard, rhythm, scale: M.scale, firstIn, lastIn }, budgeted, report)
    : [];
  return { cuts: budgeted, retakes, report };
}

function lastKeepOfFirstBlock(keep: Uint8Array): number {
  let i = 0;
  while (i < keep.length && keep[i]) i++;
  return i - 1;
}

function firstKeepOfLastBlock(keep: Uint8Array): number {
  let i = keep.length - 1;
  while (i >= 0 && keep[i]) i--;
  return i + 1;
}

/** Dernier mot (non hésitation) qui se termine juste avant l'instant `t` : sa ponctuation dit le contexte. */
function nearestWordBefore(words: readonly TextWord[], t: number): TextWord | null {
  let best: TextWord | null = null;
  let d = Infinity;
  for (const w of words) {
    if (w.start >= t || hesitationClass(w.text) === "pure") continue;
    const dist = Math.abs(w.end - t);
    if (dist < d && dist < 1.5) {
      d = dist;
      best = w;
    }
  }
  return best;
}

/**
 * Plafonds : au plus une part du clip retirée (selon le réglage), et au moins 15 s gardées.
 * Les pauses les plus longues sont raccourcies un peu moins jusqu'à rentrer dans le budget ;
 * les hésitations restent retirées en priorité.
 */
function withinBudget(cuts: Cut[], start: number, end: number, share: number, a: AudioAnalysis | null, pcm: Pcm | null, report: PlanReport): Cut[] {
  const length = end - start;
  const budget = Math.min(length * share, length - Math.min(MIN_KEEP_SECONDS, length));
  let removed = cuts.reduce((s, c) => s + c.end - c.start, 0);
  if (removed <= budget + 1e-9) return cuts.sort((x, y) => x.start - y.start);
  const out = cuts.map((c) => ({ ...c }));
  // D'abord les pauses (pas les hésitations), des plus grandes coupes aux plus petites.
  const silences = out.filter((c) => c.kind === "silence").sort((x, y) => y.end - y.start - (x.end - x.start));
  for (const c of silences) {
    if (removed <= budget + 1e-9) break;
    const excess = removed - budget;
    const length0 = c.end - c.start;
    const shrink = Math.min(excess, length0);
    // On garde plus de pause, en rapprochant la fin de coupe de son début (bords toujours dans le calme).
    const center = (c.start + c.end) / 2;
    const half = (length0 - shrink) / 2;
    if (length0 - shrink < 0.08) {
      c.end = c.start; // coupe abandonnée
    } else {
      c.start = round(center - half);
      c.end = round(center + half);
      if (a) {
        const v = checkCut(a, pcm, c, (k) => a.quiet[k] === 1);
        if (!v.ok) c.end = c.start;
        else {
          c.end = v.cut.end;
          c.fade = v.cut.fade;
          if (v.cut.corr) c.corr = v.cut.corr;
          else delete c.corr;
        }
      }
    }
    removed -= length0 - (c.end - c.start);
  }
  let result = out.filter((c) => c.end - c.start > 1e-6);
  if (removed > budget + 1e-9) {
    // Encore trop : on retire les plus petites coupes restantes.
    result.sort((x, y) => x.end - x.start - (y.end - y.start));
    while (removed > budget + 1e-9 && result.length) {
      const c = result.shift()!;
      removed -= c.end - c.start;
      report.rejected.push({ at: c.start, reason: "plafond de durée retirée atteint" });
    }
  }
  return result.sort((x, y) => x.start - y.start);
}

// ---------------------------------------------------------------------------------------------
// Prises ratées : vérification par le son
// ---------------------------------------------------------------------------------------------

interface RetakeContext {
  o: PlanOptions;
  settings: TightenSettings;
  words: TextWord[];
  a: AudioAnalysis;
  home: Map<TextWord, SoundEvent>;
  claimants: Map<SoundEvent, TextWord[]>;
  speechEvents: SoundEvent[];
  tailGuard: number;
  headGuard: number;
  rhythm: number;
  scale: number;
  firstIn: number;
  lastIn: number;
}

/** Bonus que le son peut ajouter à la certitude (il confirme ; le texte décide). */
const MAX_AUDIO_BONUS = 0.08;
/** Pause minimale qui reste entre la phrase d'avant et la reprise (s). */
const MIN_JOIN_PAUSE = 0.12;

const sayWords = (ws: readonly TextWord[]) =>
  ws
    .map((w) => w.text.trim())
    .filter(Boolean)
    .join(" ");

/**
 * Pour chaque prise ratée repérée dans le texte : la tentative se détache-t-elle dans le son, et
 * la coupe s'entendrait-elle ? Renvoie les coupes proposées (jamais dans un mot gardé).
 */
function planRetakes(c: RetakeContext, silenceCuts: readonly Cut[], report: PlanReport): Retake[] {
  const { o, settings, words, a, home, claimants, speechEvents, tailGuard, headGuard } = c;
  const { start, end } = o;
  const f = a.frames;
  const calm = (k: number) => k >= 0 && k < f.count && a.quiet[k] === 1;
  const toFrame = (t: number) => clamp(Math.round((t - f.t0) / f.hop), 0, f.count);
  const out: Retake[] = [];
  const candidates = findRetakes(words, c.firstIn, c.lastIn + 1);
  const note = (cand: RetakeCandidate, verdict: string, reason: string) =>
    report.retakes.push({ at: round(words[cand.from].start), verdict, reason });

  for (const cand of candidates) {
    if (cand.verdict !== "retake" && cand.verdict !== "possible") {
      note(cand, cand.verdict, cand.reason);
      continue;
    }
    const removedWords = words.slice(cand.from, cand.resume);
    const resumeWord = words[cand.resume];
    const reject = (reason: string, verdict = "gardée") => note(cand, verdict, `${cand.reason} ; ${reason}`);
    if (!resumeWord || removedWords[0].start < start - 0.05 || resumeWord.start >= end) {
      reject("hors du clip");
      continue;
    }
    // ---------- 1. Les sons de la tentative, et celui de la reprise ----------
    const own = new Set<SoundEvent>();
    let lost = false;
    for (const w of removedWords) {
      const e = home.get(w);
      if (e) own.add(e);
      else if (!isFillerWord(w.text)) lost = true;
    }
    const resumeSound = home.get(resumeWord);
    if (lost || !own.size || !resumeSound) {
      reject("son introuvable");
      continue;
    }
    if (own.has(resumeSound)) {
      reject("reprise enchaînée sans pause : hésitation naturelle", "natural");
      continue;
    }
    const inside = new Set(removedWords);
    // Un son de la tentative partagé avec un mot gardé : on couperait dans ce mot.
    if ([...own].some((e) => (claimants.get(e) ?? []).some((w) => !inside.has(w)))) {
      reject("tentative collée aux mots gardés");
      continue;
    }
    const ownList = [...own].sort((x, y) => x.start - y.start);
    const firstSound = ownList[0];
    const lastSound = ownList[ownList.length - 1];
    if (resumeSound.start - lastSound.end < 0.05) {
      reject("reprise enchaînée sans pause : hésitation naturelle", "natural");
      continue;
    }
    // Parole gardée (d'un autre mot) au milieu de la partie à retirer : impossible.
    const foreign = speechEvents.filter((e) => !own.has(e) && e !== resumeSound && e.end > firstSound.start && e.start < resumeSound.start);
    if (foreign.some((e) => (claimants.get(e) ?? []).some((w) => !inside.has(w)))) {
      reject("un mot gardé est entre la tentative et la reprise");
      continue;
    }
    const prev = speechEvents.filter((e) => !own.has(e) && e.end <= firstSound.start + 1e-6 && !foreign.includes(e)).pop() ?? null;
    const atStart = !prev || prev.end <= start;

    // ---------- 2. Bords de la coupe : dans le calme ----------
    // Début : juste avant la tentative (la pause d'avant reste, raccourcie comme les autres).
    let kS = -1;
    if (atStart) kS = toFrame(start);
    else {
      const lo = toFrame(prev.end + tailGuard);
      for (let k = toFrame(firstSound.start - headGuard); k > lo; k--) {
        if (calm(k) && calm(k - 1)) {
          kS = k;
          break;
        }
      }
    }
    if (kS < 0) {
      reject("pas de moment calme avant la tentative");
      continue;
    }
    // Fin : juste avant la reprise ; la respiration qui la précède est gardée (réglage).
    const breath = settings.breaths
      ? a.events.filter((e) => e.kind === "breath" && e.start >= lastSound.end - 1e-6 && e.end <= resumeSound.start + 1e-6).pop()
      : undefined;
    const endFloor = toFrame(lastSound.end + Math.max(0.02, tailGuard / 2));
    const findEnd = (from: number) => {
      for (let k = from; k > endFloor; k--) if (calm(k) && calm(k - 1)) return k;
      return -1;
    };
    let kE = findEnd(toFrame((breath ? breath.start - 0.04 : resumeSound.start) - headGuard * (breath ? 0 : 1)));
    if (kE < 0 || kE <= kS) {
      reject("pas de moment calme avant la reprise");
      continue;
    }

    // ---------- 3. Il reste une vraie pause (les phrases ne se collent pas) ----------
    const pausePart = (from: number, to: number) =>
      Math.max(0, to - from) -
      silenceCuts.reduce((sum, cut) => sum + (cut.end <= to + 1e-6 && cut.start >= from - 1e-6 ? cut.end - cut.start : 0), 0);
    const before = atStart ? 0 : pausePart(prev.end, timeOf(a, kS));
    const prevWord = words[cand.from - 1];
    const context = prevWord && prevWord.end <= firstSound.start + 0.3 ? pauseContext(prevWord.text) : "sentence";
    const wanted = atStart ? headGuard : Math.max(MIN_JOIN_PAUSE, 0.5 * TARGET[context] * c.scale * c.rhythm);
    let remaining = before + (resumeSound.start - timeOf(a, kE));
    if (remaining < wanted) {
      // Garder un peu plus de la pause qui précède la reprise.
      const k = findEnd(kE - Math.ceil((wanted - remaining) / f.hop));
      if (k > kS) {
        kE = k;
        remaining = before + (resumeSound.start - timeOf(a, kE));
      }
    }
    if (!atStart && remaining < MIN_JOIN_PAUSE - 1e-6) {
      reject("les phrases se colleraient");
      continue;
    }
    // Pause d'avant + pause de la reprise : pas plus longue qu'une pause naturelle à cet endroit
    // (la respiration gardée en plus). On retire alors aussi un peu de la pause d'avant.
    if (!atStart) {
      const natural = TARGET[context] * c.scale * c.rhythm + (breath ? breath.end - breath.start + 0.08 : 0);
      if (remaining > natural + 0.12) {
        const floorS = toFrame(prev.end + tailGuard + 0.02);
        const goal = Math.max(floorS, kS - Math.round((remaining - natural) / f.hop));
        for (let k = goal; k < kS; k++) {
          if (calm(k) && calm(k - 1)) {
            kS = k;
            break;
          }
        }
        remaining = pausePart(prev.end, timeOf(a, kS)) + (resumeSound.start - timeOf(a, kE));
      }
    }

    // ---------- 4. Contrôle qualité du raccord (comme pour les silences) ----------
    // Retirable : tout sauf la parole gardée, la reprise et la respiration gardée.
    const blocked = new Uint8Array(f.count);
    const block = (e: SoundEvent) => {
      for (let k = e.from; k < e.to; k++) blocked[k] = 1;
    };
    for (const e of speechEvents) if (!own.has(e) && (claimants.get(e) ?? []).some((w) => !inside.has(w))) block(e);
    block(resumeSound);
    if (breath) block(breath);
    const allowed = (k: number) => k >= 0 && k < f.count && !blocked[k];
    let verdict: ReturnType<typeof checkCut> | null = null;
    search: for (const ds of atStart ? [0] : [0, -1, -2]) {
      for (const de of [0, -1, -2, -3]) {
        const s0 = kS + ds;
        const e0 = kE + de;
        if (e0 <= s0 || (!atStart && !(calm(s0) && calm(s0 - 1))) || !(calm(e0) && calm(e0 - 1))) continue;
        const v = checkCut(a, atStart ? null : o.pcm ?? null, { start: atStart ? start : timeOf(a, s0), end: timeOf(a, e0) }, allowed);
        verdict ??= v;
        if (v.ok) {
          verdict = v;
          break search;
        }
      }
    }
    if (!verdict || !verdict.ok) {
      reject(verdict && !verdict.ok ? verdict.reason : "aucun raccord possible");
      continue;
    }

    // ---------- 5. Ce que dit le son de la tentative ----------
    let bonus = 0;
    // Même attaque de voix que la tentative : la personne recommence sa phrase.
    if (firstSound.f0 > 0 && resumeSound.f0 > 0 && Math.abs(resumeSound.f0 / firstSound.f0 - 1) < 0.12) bonus += 0.04;
    // Voix qui s'éteint à la fin de la tentative : phrase abandonnée.
    if (lastSound.peakDb < a.voiceDb - 8) bonus += 0.04;
    // Reprise collée à la tentative (moins de 0,1 s) : moins typique d'une prise ratée.
    if (cand.kind === "restart" && resumeSound.start - lastSound.end < 0.1) bonus -= 0.1;
    const confidence = Math.round(clamp(cand.confidence + Math.min(MAX_AUDIO_BONUS, bonus), 0, 0.97) * 100) / 100;
    if (confidence < RETAKE_POSSIBLE) {
      reject("le son ne confirme pas", "natural");
      continue;
    }
    // Une phrase abandonnée sans reprise n'est jamais coupée d'office.
    const auto = confidence >= RETAKE_SURE && cand.kind !== "abandoned";
    const cut: Cut = {
      start: round(verdict.cut.start),
      end: verdict.cut.end,
      kind: "retake",
      fade: verdict.cut.fade,
      ...(verdict.cut.corr ? { corr: verdict.cut.corr } : {}),
    };
    if (out.some((r) => r.cut.start < cut.end && r.cut.end > cut.start)) {
      reject("chevauche une autre prise ratée");
      continue;
    }
    out.push({
      id: `${words[cand.from].start.toFixed(2)}>${resumeWord.start.toFixed(2)}`,
      kind: cand.kind,
      cut,
      auto,
      confidence,
      removed: sayWords(removedWords),
      kept: sayWords(words.slice(cand.resume, cand.resume + 6)),
    });
    note(cand, auto ? "coupée" : "proposée", `${cand.reason} (certitude ${confidence})`);
  }

  // Le clip garde au moins 15 s (ou sa durée) : les coupes d'office les moins sûres deviennent des propositions.
  const length = end - start;
  const floor = Math.min(MIN_KEEP_SECONDS, length);
  const autos = out.filter((r) => r.auto).sort((x, y) => x.confidence - y.confidence);
  const removedWith = () => {
    const applied = out.filter((r) => r.auto).map((r) => r.cut);
    return mergeRetakeCuts(silenceCuts, applied).reduce((sum, cut) => sum + cut.end - cut.start, 0);
  };
  for (const r of autos) {
    if (length - removedWith() >= floor - 1e-6) break;
    r.auto = false;
    report.retakes.push({ at: r.cut.start, verdict: "proposée", reason: "clip trop court pour couper d'office" });
  }
  return out;
}

/**
 * Coupes du clip quand des prises ratées sont retirées : les pauses et hésitations qui touchent une
 * prise ratée disparaissent (elle les contient, ou sa coupe a déjà réglé la pause qui reste).
 */
export function mergeRetakeCuts(cuts: readonly Cut[], retakeCuts: readonly Cut[]): Cut[] {
  if (!retakeCuts.length) return cuts as Cut[];
  const near = 0.01;
  const kept = cuts.filter((c) => !retakeCuts.some((r) => c.start < r.end + near && c.end > r.start - near));
  return [...kept, ...retakeCuts].sort((x, y) => x.start - y.start);
}

// ---------------------------------------------------------------------------------------------
// Sans le son : repli prudent d'après la transcription
// ---------------------------------------------------------------------------------------------

/** Volume le plus fort (dB) des tranches de 0,5 s entièrement comprises dans [start, end], ou null. */
function levelIn(loudness: Loudness | undefined, start: number, end: number): number | null {
  if (!loudness?.db.length) return null;
  const values: number[] = [];
  for (let i = Math.ceil(start / loudness.step - 1e-9); (i + 1) * loudness.step <= end + 1e-9; i++) {
    if (loudness.db[i] !== undefined) values.push(loudness.db[i]);
  }
  return values.length ? Math.max(...values) : null;
}

function planFromText(o: PlanOptions, settings: TightenSettings, words: TextWord[]): Plan {
  const M = MODES[settings.mode];
  const report: PlanReport = { basis: "text", pauses: 0, shortened: 0, removed: [], kept: [], breathsKept: 0, rejected: [], rhythm: 1, retakes: [] };
  const { start, end, loudness } = o;
  const speech = words.filter((w) => w.end > start && w.start < end && !isFillerWord(w.text) && bare(w.text));
  if (!speech.length) return { cuts: [], retakes: [], report };
  const voiceValues = loudness?.db.length
    ? speech.map((w) => loudness.db[Math.floor((w.start + w.end) / 2 / loudness.step)]).filter((v): v is number => v !== undefined)
    : [];
  const voice = voiceValues.length ? median(voiceValues) : null;
  /** Le blanc est-il vraiment calme ? Sans mesure possible : seulement s'il est très long. */
  const calm = (a: number, b: number) => {
    const level = levelIn(loudness, a, b);
    if (level === null || voice === null) return b - a >= 1.0;
    return level < voice - 15;
  };
  // Les instants de la transcription peuvent se tromper de 0,1 à 0,3 s : larges marges.
  const after = 0.22;
  const before = 0.2;
  const cuts: Cut[] = [];
  const minGap = settings.mode === "light" ? 1.2 : settings.mode === "strong" ? 0.7 : 0.9;
  const first = speech[0];
  const last = speech[speech.length - 1];
  const head = Math.max(0.45, M.head + before);
  if (first.start - start - head >= M.minRemoval && calm(start, first.start - before)) cuts.push({ start, end: round(first.start - head), kind: "silence" });
  for (let i = 0; i + 1 < speech.length; i++) {
    const a = speech[i];
    const b = speech[i + 1];
    if (a.end < start || b.start > end) continue;
    const gap = b.start - a.end;
    if (gap < minGap) continue;
    report.pauses++;
    const ctx = pauseContext(a.text);
    const T = Math.max(0.45, TARGET[ctx === "suspension" && settings.expressive ? "expressive" : ctx] * M.scale);
    const keepTarget = Math.min(M.max * 1.2, T + M.compress * (gap - T));
    const keepAfter = Math.max(after, 0.55 * keepTarget);
    const keepBefore = Math.max(before, keepTarget - keepAfter);
    const cs = a.end + keepAfter;
    const ce = b.start - keepBefore;
    if (ce - cs < M.minRemoval || !calm(a.end + after, b.start - before)) continue;
    cuts.push({ start: round(cs), end: round(ce), kind: "silence" });
    report.shortened++;
  }
  const tail = Math.max(0.6, M.tail + after);
  if (end - last.end - tail >= M.minRemoval && calm(last.end + after, end)) cuts.push({ start: round(last.end + tail), end, kind: "silence" });
  // Sans le son, rien ne prouve qu'une tentative se détache de la reprise : aucune prise ratée proposée.
  return { cuts: withinBudget(cuts, start, end, M.share, null, null, report), retakes: [], report };
}
