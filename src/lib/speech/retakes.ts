/**
 * Prises ratées dans la transcription : phrase recommencée, erreur de diction suivie d'une
 * correction, mots répétés sans le vouloir, phrase commencée puis abandonnée.
 *
 * Une répétition n'est JAMAIS retirée parce qu'elle existe : chaque répétition est classée en
 * - prise ratée (« Bonjour, aujourd'hui nous allons… Bonjour, aujourd'hui je vais ») ;
 * - hésitation naturelle (petit bégaiement enchaîné, déjà traité avec les « euh ») ;
 * - répétition volontaire (« très très », « non non non », énumération « un chat, un chien ») ;
 * - insistance rhétorique (« On ne lâche rien. On ne lâche rien ! », phrases parallèles).
 * Seules les prises ratées (et, à vérifier, les cas « possibles ») deviennent des propositions ;
 * le son les vérifie ensuite (lib/speech/plan.ts) et l'utilisateur garde le dernier mot.
 *
 * Indices utilisés, sans IA : mots identiques ou presque (diction), ponctuation de la
 * transcription (« … », « - » : phrase coupée), mot de fin impossible (« nous allons », « pour »),
 * pause avant la reprise, mots de correction (« pardon », « je recommence »). Le texte est comparé
 * avec les outils de l'analyse éditoriale (`bare`, `sentenceEnds` d'editorial.ts, dans lib/ai/sentences.ts
 * pour ne pas charger toute l'analyse dans le moteur des silences).
 *
 * Fonctions pures (tests/retakes.test.ts).
 */
import { bare as plain, sentenceEnds } from "../ai/sentences";
import { hesitationClass, type TextWord } from "./hesitations";

export type RetakeKind = "restart" | "correction" | "repeat" | "abandoned";

/** Ce qu'est la répétition : seules « retake » et « possible » deviennent des propositions de coupe. */
export type RetakeVerdict = "retake" | "possible" | "natural" | "deliberate" | "rhetorical";

export interface RetakeCandidate {
  /** Premier mot de la tentative ratée (indice dans la liste donnée). */
  from: number;
  /** Fin de la tentative (exclue) : mots de correction (« pardon ») et « euh » entre `to` et `resume`. */
  to: number;
  /** Premier mot gardé : début de la reprise. */
  resume: number;
  kind: RetakeKind;
  verdict: RetakeVerdict;
  /** 0 à 1 : certitude qu'il s'agit d'une prise ratée. */
  confidence: number;
  /** Pourquoi (diagnostic). */
  reason: string;
}

/** Au-dessus : prise ratée (coupe appliquée si le son confirme) ; entre les deux : proposée seulement. */
export const RETAKE_SURE = 0.75;
export const RETAKE_POSSIBLE = 0.5;

/** Tentative la plus longue examinée (mots) et durée maximale (s). */
const MAX_ATTEMPT_WORDS = 12;
const MAX_ATTEMPT_SECONDS = 5;

/** Petits mots : une phrase ne finit pas sur eux (« nous allons », « pour », « the »). */
const INCOMPLETE_END = new Set(
  (
    "je j tu il elle on nous vous ils elles le la les l un une des du de d au aux et ou mais donc car " +
    "pour par avec sans dans sur sous en a à que qu qui quand si ce cet cette ces mon ma mes ton ta tes " +
    "son sa ses notre nos votre vos leur leurs c est sont va vais vas allons allez vont ai as avons avez " +
    "ont faut peut peux veux veut dois doit suis es sommes etes fait vraiment tres plus " +
    "i we you he she they it the an and or but so to of in on at for with from my your our their this that " +
    "is are was were will going gonna have has can be just very"
  ).split(" "),
);

/** Petits mots grammaticaux : leur répétition est un bégaiement, jamais une insistance. */
const FUNCTION_WORDS = new Set(
  (
    "je j tu il elle on ils elles le la les l un une des du de d et ou mais donc en dans sur pour par " +
    "avec a au aux ce c ca qui que qu quand c est j ai qu il qu on i the a an and but to of in on it we you they he she my its"
  ).split(" "),
);

/** Mots qu'on répète exprès (insistance) : « très très », « non non », « vite vite ». */
const EMPHATIC = new Set(
  (
    "tres trop vraiment beaucoup super vite encore jamais toujours non oui si bon allez attends tiens voila " +
    "hop go bravo merci stop oh ah wow haha ha hi plus moins bien tout rien grave enorme incroyable fou dingue " +
    "lentement doucement petit grand loin longtemps fort " +
    "very really so no yes never ever come wait please thanks more much go stop"
  ).split(" "),
);

/** Mots de correction entre la tentative et la reprise. Forts : la personne dit qu'elle se reprend. */
const STRONG_MARKERS = [
  "pardon",
  "non pardon",
  "oups",
  "je recommence",
  "je reprends",
  "on recommence",
  "on reprend",
  "excusez moi",
  "excuse moi",
  "je me suis trompe",
  "sorry",
  "oops",
  "my bad",
  "let me start again",
  "let me try again",
  "let me start over",
];
/** Faibles : souvent une vraie reformulation, gardée dans le discours (« enfin », « je veux dire »). */
const WEAK_MARKERS = ["enfin", "je veux dire", "non", "attends", "ou plutot", "plutot", "bon", "bref", "i mean", "wait", "or rather", "anyway"];
const markerRe = (list: string[]) => new RegExp(`^(?:(?:${list.map((m) => m.replace(/ /g, " ")).join("|")})(?: |$))+$`);
const ANY_MARKERS = markerRe([...STRONG_MARKERS, ...WEAK_MARKERS]);
const STRONG_IN = new RegExp(`(?:^| )(?:${STRONG_MARKERS.join("|")})(?: |$)`);

type Ending = "sentence" | "suspension" | "dash" | "clause" | "none";

/** Ponctuation de fin du mot, telle que la transcription l'a écrite. */
export function ending(text: string): Ending {
  const s = text.trim().replace(/["»”')\]]+$/, "");
  if (/(…|\.\.\.)$/.test(s)) return "suspension";
  if (/[-‐–—]$/.test(s)) return "dash";
  if (/[.!?]$/.test(s)) return "sentence";
  if (/[,;:]$/.test(s)) return "clause";
  return "none";
}

/** Radical grossier : sans marque de pluriel ou de féminin (« grandes » → « grand »). */
const stem = (w: string) => w.replace(/(es|e|s|x|nt)$/, "");

/** Distance d'édition (petits mots seulement). */
function distance(a: string, b: string): number {
  if (Math.abs(a.length - b.length) > 3) return 99;
  const row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cur = row[j];
      row[j] = Math.min(row[j] + 1, row[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1));
      prev = cur;
    }
  }
  return row[b.length];
}

/** Même mot mal prononcé (« probème » / « problème ») : proche, mais pas identique. */
export function nearWord(a: string, b: string): boolean {
  if (!a || !b || a === b) return false;
  // Chiffres (« 2024, 2025 ») et groupes de mots : jamais une erreur de diction.
  if (/[0-9 ]/.test(a) || /[0-9 ]/.test(b)) return false;
  const n = Math.min(a.length, b.length);
  if (n < 4) return false;
  // Même attaque (le mot est commencé juste, puis raté) et peu de différences.
  if (a[0] !== b[0]) return false;
  return distance(a, b) <= Math.max(1, Math.floor(n / 4));
}

/**
 * Cherche les prises ratées parmi les mots `words` (triés) dont l'indice est dans [from, to)
 * (les autres servent de contexte). Renvoie aussi les répétitions gardées, avec la raison.
 */
export function findRetakes(words: readonly TextWord[], from = 0, to = words.length): RetakeCandidate[] {
  const n = words.length;
  const lo = Math.max(0, from);
  const hi = Math.min(n, to);
  if (hi - lo < 2) return [];
  const tok = words.map((w) => plain(w.text));
  const ends = sentenceEnds(words);
  const isFiller = (k: number) => hesitationClass(words[k].text) === "pure" || hesitationClass(words[k].text) === "hum";
  const gap = (k: number) => (k > 0 ? words[k].start - words[k - 1].end : Infinity);
  /** Le mot k commence une phrase ou une proposition (ponctuation, pause, « euh » avant). */
  const phraseStart = (k: number) =>
    k === 0 || ending(words[k - 1].text) !== "none" || gap(k) >= 0.3 || isFiller(k - 1) || (ends[k - 1] && gap(k) >= 0.2);

  const found: RetakeCandidate[] = [];
  for (let j = lo + 1; j < hi; j++) {
    if (!tok[j] || isFiller(j)) continue;
    // Entre la tentative et la reprise : « euh » et mots de correction (« pardon »), retirés avec elle.
    let ae = j - 1;
    let between = "";
    for (let k = j - 1; k >= Math.max(lo, j - 6); k--) {
      const s = words
        .slice(k, j)
        .map((w, x) => (isFiller(k + x) ? "" : tok[k + x]))
        .filter(Boolean)
        .join(" ");
      if (s === "" || ANY_MARKERS.test(s)) {
        ae = k - 1;
        between = s;
      } else break;
    }
    if (ae < lo) continue;
    const strong = between !== "" && STRONG_IN.test(between);
    const weak = between !== "" && !strong;

    // Début de la tentative : le plus proche qui commence comme la reprise.
    let i = -1;
    let exactStutter = false;
    for (let k = ae; k >= Math.max(lo, ae - MAX_ATTEMPT_WORDS + 1); k--) {
      if (words[ae].end - words[k].start > MAX_ATTEMPT_SECONDS) break;
      const misspoken = k === ae && nearWord(tok[k], tok[j]);
      const same = tok[k] === tok[j] || misspoken;
      if (!same) continue;
      // Mot raté puis repris au milieu d'une phrase (« un probème… problème ») : il faut une coupure nette.
      const cut = ending(words[k].text);
      if (misspoken && !phraseStart(k) && (cut === "suspension" || cut === "dash" || (cut === "none" && gap(j) >= 0.15))) {
        i = k;
        break;
      }
      // Répétition immédiate (« on va on va voir », « le le le ») : n'importe où dans la phrase.
      const block = between === "" && tok.slice(k, ae + 1).every((t, x) => t === tok[j + x]);
      if (phraseStart(k) || block) {
        i = k;
        exactStutter = block && !phraseStart(k);
        break;
      }
    }
    // Correction annoncée (« Nous allons, pardon, je vais ») : la tentative peut ne rien partager.
    if (i < 0 && strong) {
      for (let k = ae; k >= Math.max(lo, ae - 5); k--) {
        if (phraseStart(k)) {
          i = k;
          break;
        }
      }
    }
    if (i < 0) continue;
    const c = classify(i, ae, j, between, strong, weak, exactStutter);
    if (c) found.push(c);
  }
  // Phrase commencée puis abandonnée, sans reprise : seulement proposée (jamais coupée d'office).
  for (let k = lo; k + 1 < hi; k++) {
    const e = ending(words[k].text);
    const next = words[k + 1];
    const newSentence = /^[\p{Lu}]/u.test(next.text.trim().replace(/^["«“'(]+/, ""));
    const clearCut = e === "dash" || (e === "suspension" && INCOMPLETE_END.has(tok[k]) && next.start - words[k].end >= 0.6);
    const proposed = found.some((c) => (c.verdict === "retake" || c.verdict === "possible") && k >= c.from && k < c.resume);
    if (!clearCut || !newSentence || proposed) continue;
    let s = k;
    while (s > lo && !phraseStart(s) && k - s < 6) s--;
    if (!phraseStart(s) || k - s >= 6) continue;
    found.push({
      from: s,
      to: k + 1,
      resume: k + 1,
      kind: "abandoned",
      verdict: "possible",
      confidence: RETAKE_POSSIBLE + 0.05,
      reason: "phrase commencée puis abandonnée",
    });
  }
  return resolve(found);

  // ---------------------------------------------------------------------------------------------

  function classify(i: number, ae: number, j: number, between: string, strong: boolean, weak: boolean, stutter: boolean): RetakeCandidate | null {
    const lenA = ae - i + 1;
    let m = 0;
    while (m < lenA && j + m < hi && tok[i + m] === tok[j + m]) m++;
    const diction = m < lenA && j + m < hi && nearWord(tok[i + m], tok[j + m]);
    const end = ending(words[ae].text);
    const last = tok[ae];
    const pause = words[j].start - words[ae].end;
    // La reprise va plus loin que la tentative (sinon : la même phrase dite deux fois).
    const continues = m >= 1 && j + m < n && !sentenceAt(j + m - 1);
    const base = { from: i, to: ae + 1, resume: j };
    const make = (kind: RetakeKind, confidence: number, reason: string, fallback: RetakeVerdict = "natural"): RetakeCandidate => {
      let conf = confidence + (strong ? 0.2 : weak ? 0.05 : 0);
      conf = Math.max(0, Math.min(0.97, conf));
      const verdict: RetakeVerdict = conf >= RETAKE_SURE ? "retake" : conf >= RETAKE_POSSIBLE ? "possible" : fallback;
      const why = verdict === fallback ? `ressemble à : ${reason}, mais indices trop faibles` : reason;
      return { ...base, kind, verdict, confidence: Math.round(conf * 100) / 100, reason: strong ? `${why} ; correction annoncée (« ${between} »)` : why };
    };
    const keep = (kind: RetakeKind, verdict: RetakeVerdict, reason: string): RetakeCandidate => ({ ...base, kind, verdict, confidence: 0.2, reason });

    // --- Correction annoncée sans mot commun : « Nous allons, pardon, je vais ».
    if (m === 0 && !diction) {
      if (!strong || lenA > 5) return null;
      return make("correction", 0.62, "tentative remplacée après un mot de correction");
    }

    // --- Un seul mot répété.
    if (lenA === 1) {
      const t = tok[i];
      // Trois fois ou plus : « non non non », « le le le » (en comptant avant et après).
      let first = i;
      while (first > 0 && tok[first - 1] === t) first--;
      let last1 = j;
      while (last1 + 1 < n && tok[last1 + 1] === t) last1++;
      const run = last1 - first + 1;
      if (diction && !strong) {
        // Après une virgule, ce peut être une énumération (« petits, petites ») : à vérifier seulement.
        const sure = end === "suspension" || end === "dash" || (end === "none" && pause >= 0.12);
        return make("correction", sure ? 0.8 : end === "clause" ? 0.6 : 0.5, "mot mal prononcé puis repris");
      }
      if (EMPHATIC.has(t)) return keep("repeat", "deliberate", "mot répété pour insister (« très très »)");
      if (FUNCTION_WORDS.has(t)) {
        // « je je » : traité avec les hésitations (lib/speech/hesitations.ts). « le le le » : ici.
        if (run >= 3 && !stutterIsList(j)) return make("repeat", 0.82, "petit mot répété plusieurs fois (bégaiement)");
        return null;
      }
      if (run >= 3) return keep("repeat", "deliberate", "mot répété trois fois : effet voulu");
      if (end === "sentence") return keep("repeat", "rhetorical", "mot repris après un point : insistance");
      if (end === "clause" && !strong) return keep("repeat", "deliberate", "mot repris après une virgule : insistance ou énumération");
      if (cutOffWord(ae) || end === "suspension") return make("repeat", 0.68, "mot coupé puis repris");
      return make("repeat", pause >= 0.25 ? 0.55 : 0.4, "mot répété (rythme ou hésitation ?)", "natural");
    }

    // --- La tentative est reprise mot pour mot, puis la phrase continue : « je suis venu pour… je suis venu pour vous parler ».
    if (m === lenA) {
      if (!continues) return keep("repeat", "rhetorical", "phrase dite deux fois de suite : insistance");
      if (end === "sentence" && !INCOMPLETE_END.has(last) && !strong) return keep("restart", "rhetorical", "phrase complète reprise (anaphore, insistance)");
      if (stutter) {
        // « on va on va voir » : répétition enchaînée au milieu d'une phrase.
        if (lenA > 3) return null;
        // Le son dira si la répétition est détachée (coupe possible) ou enchaînée (hésitation naturelle).
        return make("repeat", 0.78, "groupe de mots répété au milieu d'une phrase");
      }
      if (end === "suspension" || end === "dash") return make("restart", 0.88, "phrase coupée puis recommencée");
      // Phrase arrêtée sur un mot qui ne peut pas la finir (« je suis venu pour. »), quelle que soit la ponctuation.
      if (INCOMPLETE_END.has(last) && end !== "clause") return make("restart", 0.82, "phrase interrompue puis recommencée");
      if (end === "none") return make("restart", pause >= 0.2 ? 0.78 : 0.66, "phrase interrompue puis recommencée");
      // Virgule : « Il faut, il faut absolument » peut être voulu.
      // « Le sport, le sport c'est la vie » : groupe complet repris = insistance, pas proposé.
      return make("restart", INCOMPLETE_END.has(last) ? 0.7 : 0.45, "début de phrase repris après une virgule", "deliberate");
    }

    // --- La reprise diverge : correction ou reformulation.
    const tail = lenA - m;
    if (diction) {
      // « le probème, le problème » : un mot raté puis corrigé, vers la fin de la tentative.
      if (tail > 2) return null;
      const a = tok[i + m];
      const b = tok[j + m];
      // « les grands, les grandes » : accord différent après une virgule = énumération.
      const variant = stem(a) === stem(b);
      if (end === "clause" && variant && !strong) return keep("correction", "deliberate", "énumération (même mot, accord différent)");
      if (end === "sentence" && !strong) return make("correction", 0.6, "mot repris autrement après un point");
      // Mot qui n'est pas une autre forme du même mot (« probème » / « problème ») : erreur de diction.
      return make("correction", variant ? 0.76 : 0.86, "erreur de diction corrigée aussitôt");
    }
    // Phrase complète suivie d'une autre qui commence pareil : parallélisme voulu.
    if (end === "sentence" && !INCOMPLETE_END.has(last) && !strong) return keep("restart", "rhetorical", "phrases parallèles (même début, suites différentes)");
    if (tail > 4) return null;
    // Énumération : « un chat, un chien » (seul un petit mot en commun, virgule).
    if (m === 1 && FUNCTION_WORDS.has(tok[i]) && end === "clause" && !strong) return keep("restart", "deliberate", "énumération (« un chat, un chien »)");
    if (m === 1 && FUNCTION_WORDS.has(tok[i]) && end === "none" && !INCOMPLETE_END.has(last) && !strong) return null;
    // Virgule sans mot de fin impossible (« et puis on a vu, et puis on est partis ») : discours naturel.
    let conf = end === "suspension" || end === "dash" ? 0.8 : INCOMPLETE_END.has(last) ? 0.7 : end === "none" ? 0.6 : 0.4;
    if (m >= 2) conf += 0.08;
    // Un seul petit mot en commun (« on va parler du-… on commence ») : lien faible avec la reprise.
    if (m === 1 && FUNCTION_WORDS.has(tok[i])) conf -= 0.15;
    if (pause >= 0.3) conf += 0.03;
    return make("restart", conf, m >= 2 ? "phrase recommencée et corrigée" : "phrase reformulée aussitôt", "natural");
  }

  /** Le mot k se termine-t-il par une coupure (« pro- », « all… ») ? */
  function cutOffWord(k: number) {
    const e = ending(words[k].text);
    return e === "dash" || e === "suspension";
  }

  function sentenceAt(k: number) {
    return k >= 0 && k < n && ending(words[k].text) === "sentence";
  }

  /** « le, le, le » séparés par des virgules : une énumération, pas un bégaiement. */
  function stutterIsList(j: number) {
    return ending(words[j - 1].text) === "clause";
  }
}

/** Garde la meilleure proposition quand deux se chevauchent ; relie les reprises en chaîne. */
function resolve(list: RetakeCandidate[]): RetakeCandidate[] {
  const proposals = list.filter((c) => c.verdict === "retake" || c.verdict === "possible");
  const others = list.filter((c) => c.verdict !== "retake" && c.verdict !== "possible");
  proposals.sort((a, b) => a.from - b.from || b.confidence - a.confidence);
  const kept: RetakeCandidate[] = [];
  for (const c of proposals) {
    const prev = kept[kept.length - 1];
    if (!prev || c.from >= prev.resume) {
      // « On va… on va… on va voir » : deux tentatives de suite, une seule coupe.
      if (prev && c.from === prev.resume && prev.verdict === c.verdict) {
        kept[kept.length - 1] = {
          ...prev,
          to: c.to,
          resume: c.resume,
          confidence: Math.min(prev.confidence, c.confidence),
          reason: `${prev.reason} (plusieurs fois)`,
        };
        continue;
      }
      kept.push(c);
      continue;
    }
    // Chevauchement : la plus sûre ; à égalité, la plus ancienne (elle couvre la tentative entière).
    if (c.confidence > prev.confidence + 0.05) kept[kept.length - 1] = c;
  }
  const covered = (c: RetakeCandidate) => kept.some((k) => c.from < k.resume && c.resume > k.from);
  return [...kept, ...others.filter((c) => !covered(c))].sort((a, b) => a.from - b.from);
}
