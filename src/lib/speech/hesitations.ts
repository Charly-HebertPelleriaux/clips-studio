/**
 * Hésitations dans le texte transcrit : « euh », « hum », « bah », répétitions involontaires
 * (« je je »), faux départs (« pro- problème »). Un mot n'est jamais retiré parce qu'il est dans
 * une liste : son rôle dans la phrase est examiné (réponse, surprise, insistance…). En cas de doute,
 * il est gardé. Le son vérifie ensuite chaque candidat (lib/speech/plan.ts).
 *
 * Fonctions pures (tests/speech.test.ts).
 */

/** Niveau de suppression des hésitations choisi par l'utilisateur. */
export type HesitationLevel = "keep" | "clear" | "all";

export interface TextWord {
  text: string;
  start: number;
  end: number;
}

/** Mot sans accents, sans ponctuation, en minuscules (« Euh… » → « euh », « C'est » → « cest »). */
export const bare = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}]/gu, "");

/** Sons d'hésitation sans aucun sens : « euh », « heu », « euhm », « uh », « um », « er », « erm ». */
const PURE = /^(e+u+h*m*|h+e+u+h*|u+h+|u+m+|u+h+m+|e+r+m*)$/;
/** « Hum », « hmm », « mmh », « mm » : hésitation… ou réponse, accord, réflexion à voix haute. */
const HUM = /^(h+u+m+|h+m+|m+h+|m+)$/;
/** Accord typique (« mhm », « mmhmm ») : presque toujours une réponse. */
const AGREE = /^(m+h+m+|m+h+m+h+m+|u+h+u+h+)$/;
/** Petits mots de discours : « bah », « ben », « beh ». Souvent volontaires (« bah oui »). */
const MARKER = /^(b+a+h+|b+e+n+|b+e+h+)$/;
/** Après « bah » / « ben », ces mots montrent une intention : on garde. */
const MARKER_KEEP_AFTER = new Set(
  "oui ouais non si voila quoi evidemment alors sur justement ecoute attends dis voyons tiens disons franchement bon oh ah ca".split(" "),
);

/**
 * Petits mots grammaticaux : une répétition (« le le », « je je ») est un bégaiement, jamais une
 * insistance. Exclus : « nous nous » / « vous vous » (verbes pronominaux), « si si », « non non »,
 * « très très », « that that », « had had »…
 */
const FUNCTION_WORDS = new Set(
  (
    "je j tu il elle on ils elles le la les l un une des du de d et ou mais donc en dans sur pour par avec a au aux ce c ca " +
    "qui que qu quand cest jai quil quon " +
    "i the a an and but to of in on it we you they he she my its im"
  ).split(" "),
);

export type HesitationKind = "filler" | "repeat" | "false-start";

export interface HesitationCandidate {
  /** Indice du mot dans la liste donnée. */
  index: number;
  kind: HesitationKind;
  /** 0 à 1 : certitude qu'il s'agit d'une hésitation involontaire. */
  confidence: number;
  /** Pourquoi (pour le diagnostic). */
  reason: string;
}

export interface HesitationDecision extends HesitationCandidate {
  /** Retirer (si le son le confirme) ou garder. */
  remove: boolean;
}

const lastChar = (s: string) => s.trim().slice(-1);
const endsSentence = (s: string) => /[.!?…]["»”']?$/.test(s.trim());
const endsQuestionOrExclamation = (s: string) => /[!?]["»”']?$/.test(s.trim());
const startsLower = (s: string) => /^[\p{Ll}]/u.test(s.trim().replace(/^["«“'(]+/, ""));

/** Le mot est-il une hésitation sonore (« euh », « hmm »…) ? Sans tenir compte du contexte. */
export function isFillerWord(text: string): boolean {
  const b = bare(text);
  return b.length > 0 && (PURE.test(b) || HUM.test(b) || AGREE.test(b));
}

/** Mot pour lequel la question se pose (hésitation possible), toutes catégories confondues. */
export function hesitationClass(text: string): "pure" | "hum" | "agree" | "marker" | null {
  const b = bare(text);
  if (!b) return null;
  if (PURE.test(b)) return "pure";
  if (AGREE.test(b)) return "agree";
  if (HUM.test(b)) return "hum";
  if (MARKER.test(b)) return "marker";
  return null;
}

/**
 * Examine chaque mot de `words` (triés) et dit quelles hésitations retirer selon le niveau choisi.
 * Seuls les mots dont l'indice est dans [from, to) sont examinés (les autres servent de contexte).
 */
export function findHesitations(
  words: readonly TextWord[],
  level: HesitationLevel,
  from = 0,
  to = words.length,
): HesitationDecision[] {
  const out: HesitationDecision[] = [];
  if (level === "keep") return out;
  const all = level === "all";
  for (let i = Math.max(0, from); i < Math.min(to, words.length); i++) {
    const w = words[i];
    const prev = words[i - 1];
    const next = words[i + 1];
    const cls = hesitationClass(w.text);
    const gapBefore = prev ? w.start - prev.end : Infinity;
    const gapAfter = next ? next.start - w.end : Infinity;
    /** Le mot forme une phrase à lui seul : réponse (« Hmm. »), réaction. */
    const alone =
      (!prev || endsSentence(prev.text) || gapBefore > 1.2) &&
      (!next || endsSentence(w.text) || (gapAfter > 0.8 && !startsLower(next.text)));

    if (cls === "pure") {
      if (endsQuestionOrExclamation(w.text)) {
        out.push({ index: i, kind: "filler", confidence: 0.2, reason: "surprise ou question (« euh ?! »)", remove: false });
      } else if (prev && lastChar(prev.text) === "?" && alone) {
        out.push({ index: i, kind: "filler", confidence: 0.3, reason: "réponse hésitante à une question", remove: false });
      } else if (/…|\.\.\.$/.test(w.text.trim()) && (!next || gapAfter > 1)) {
        // Phrase laissée en suspens sur une hésitation : c'est le sens (doute) ; seulement en « tout retirer ».
        out.push({ index: i, kind: "filler", confidence: 0.55, reason: "hésitation qui exprime le doute", remove: all });
      } else {
        out.push({ index: i, kind: "filler", confidence: 0.9, reason: "« euh » sans rôle dans la phrase", remove: true });
      }
      continue;
    }
    if (cls === "agree") {
      out.push({ index: i, kind: "filler", confidence: 0.2, reason: "accord (« mhm »)", remove: false });
      continue;
    }
    if (cls === "hum") {
      if (endsQuestionOrExclamation(w.text)) {
        out.push({ index: i, kind: "filler", confidence: 0.15, reason: "« hmm ? » ou « mmh ! » expressif", remove: false });
      } else if (alone) {
        out.push({ index: i, kind: "filler", confidence: 0.25, reason: "réponse ou réflexion (« Hmm. »)", remove: false });
      } else if (next && words[i + 1] && hesitationClass(next.text) === "hum") {
        out.push({ index: i, kind: "filler", confidence: 0.25, reason: "« mmh mmh » (accord)", remove: false });
      } else {
        const midPhrase = prev && !endsSentence(prev.text) && next && gapAfter < 1.5;
        out.push({
          index: i,
          kind: "filler",
          confidence: midPhrase ? 0.75 : 0.5,
          reason: midPhrase ? "« hum » au milieu d'une phrase" : "« hum » en début de phrase",
          remove: midPhrase ? true : all,
        });
      }
      continue;
    }
    if (cls === "marker") {
      // « Bah », « ben » : gardés, sauf en « tout retirer » s'ils font partie d'une hésitation
      // (« bah euh… », « ben… je… je »).
      const nextBare = next ? bare(next.text) : "";
      const cluster = next && (hesitationClass(next.text) === "pure" || (gapAfter > 0.4 && !MARKER_KEEP_AFTER.has(nextBare)));
      const intentional = endsQuestionOrExclamation(w.text) || MARKER_KEEP_AFTER.has(nextBare) || alone;
      out.push({
        index: i,
        kind: "filler",
        confidence: cluster && !intentional ? 0.55 : 0.2,
        reason: intentional ? "« bah » / « ben » voulu (« bah oui »)" : cluster ? "« bah » dans une hésitation" : "« bah » / « ben » gardé",
        remove: all && Boolean(cluster) && !intentional,
      });
      continue;
    }

    // Répétition involontaire d'un petit mot : « je je pense », « le le problème ».
    if (next) {
      const a = bare(w.text);
      const b = bare(next.text);
      const third = words[i + 2] ? bare(words[i + 2].text) : "";
      const before = prev ? bare(prev.text) : "";
      if (a && a === b && FUNCTION_WORDS.has(a) && third !== a && before !== a && !/[.!?…,;:]$/.test(w.text.trim())) {
        const quick = gapAfter < 0.45;
        const ok = gapAfter < 0.8 && Boolean(words[i + 2]);
        if (ok) {
          out.push({
            index: i,
            kind: "repeat",
            confidence: quick ? 0.8 : 0.6,
            reason: "petit mot répété (« je je »)",
            remove: quick || all,
          });
          continue;
        }
      }
      // Faux départ marqué par la transcription : « pro- problème ».
      if (/[-‐–]$/.test(w.text.trim()) && a.length >= 2 && b.startsWith(a) && b.length > a.length && gapAfter < 1) {
        out.push({ index: i, kind: "false-start", confidence: 0.65, reason: "mot commencé puis repris", remove: all });
      }
    }
  }
  return out;
}

/** Ponctuation de fin du mot : contexte de la pause qui suit. */
export type PauseContext = "word" | "clause" | "sentence" | "question" | "suspension";

export function pauseContext(text: string | undefined): PauseContext {
  const s = (text ?? "").trim().replace(/["»”')\]]+$/, "");
  if (/(…|\.\.\.)$/.test(s)) return "suspension";
  if (/\?$/.test(s)) return "question";
  if (/[.!]$/.test(s)) return "sentence";
  if (/[,;:—–]$/.test(s)) return "clause";
  return "word";
}

/** Nombre de syllabes approximatif d'un mot (groupes de voyelles), pour le débit de parole. */
export function syllables(text: string): number {
  const b = bare(text);
  if (!b) return 0;
  const groups = b.match(/[aeiouyàâäéèêëîïôöùûü]+/g)?.length ?? 0;
  // « e » muet final en français (« parle ») : ne compte pas comme syllabe.
  const muted = /[^aeiouy]e$/.test(b) && groups > 1 ? 1 : 0;
  return Math.max(1, groups - muted);
}
