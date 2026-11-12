/**
 * Correction à la main du texte des sous-titres (erreur de transcription).
 *
 * Le karaoké a besoin de savoir quand chaque mot est dit. Quand on corrige une phrase, on garde
 * donc le minutage des mots inchangés (comparaison mot à mot, sans tenir compte des majuscules,
 * accents et ponctuation) ; les mots remplacés ou ajoutés se partagent le temps des mots qu'ils
 * remplacent (ou le silence où ils s'insèrent), selon leur longueur.
 * Texte vide : le sous-titre est gardé (mêmes bornes) mais n'affiche plus rien.
 * Fonctions pures (tests/subtitle-edit.test.ts).
 */
import type { SubtitleCue, SubtitleWord } from "./edit-plan";

const key = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]/gu, "");

/** Durée minimale donnée à un mot ajouté (karaoké lisible). */
const MIN_WORD_SECONDS = 0.15;

/** Couples (ancien mot, nouveau mot) identiques, dans l'ordre : plus longue sous-suite commune. */
function matches(old: string[], next: string[]): [number, number][] {
  const n = old.length;
  const m = next.length;
  const dp = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = old[i] && old[i] === next[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const pairs: [number, number][] = [];
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (old[i] && old[i] === next[j]) {
      pairs.push([i, j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) i++;
    else j++;
  }
  return pairs;
}

/** Répartit des mots sur [start, end] selon leur longueur. */
function spread(texts: string[], start: number, end: number): SubtitleWord[] {
  const total = texts.reduce((s, t) => s + t.length + 1, 0) || 1;
  let at = start;
  return texts.map((text) => {
    const d = ((end - start) * (text.length + 1)) / total;
    const w = { text, start: at, end: at + d };
    at += d;
    return w;
  });
}

const round = (t: number) => Math.round(t * 1000) / 1000;

/** Le sous-titre avec un nouveau texte ; minutage mot à mot gardé autant que possible. */
export function editCueText(cue: SubtitleCue, text: string): SubtitleCue {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean === cue.text.replace(/\s+/g, " ").trim()) return cue;
  if (!clean) return { ...cue, text: "", ...(cue.words ? { words: [] } : {}) };
  if (!cue.words?.length) return { ...cue, text: clean };

  const old = cue.words;
  const tokens = clean.split(" ");
  const anchors: [number, number][] = [...matches(old.map((w) => key(w.text)), tokens.map(key)), [old.length, tokens.length]];
  const words: SubtitleWord[] = [];
  let oi = 0;
  let nj = 0;
  for (const [ai, aj] of anchors) {
    const oldBlock = old.slice(oi, ai);
    const newBlock = tokens.slice(nj, aj);
    if (newBlock.length) {
      // Temps disponible : celui des mots remplacés, sinon le silence entre les mots voisins.
      let start = oldBlock.length ? oldBlock[0].start : (words[words.length - 1]?.end ?? cue.start);
      let end = oldBlock.length ? oldBlock[oldBlock.length - 1].end : ai < old.length ? old[ai].start : cue.end;
      const need = MIN_WORD_SECONDS * newBlock.length;
      if (end - start < need) {
        start = Math.max(cue.start, start - (need - (end - start)) / 2);
        end = Math.min(cue.end, Math.max(end, start + need));
      }
      words.push(...spread(newBlock, start, Math.max(start, end)));
    }
    if (ai < old.length) words.push({ text: tokens[aj], start: old[ai].start, end: old[ai].end });
    oi = ai + 1;
    nj = aj + 1;
  }
  // Ordre et bornes toujours valables (un mot ajouté a pu emprunter un peu de temps aux voisins).
  let last = cue.start;
  const ordered = words.map((w) => {
    const start = Math.min(Math.max(w.start, last, cue.start), cue.end);
    const end = Math.min(Math.max(w.end, start), cue.end);
    last = start;
    return { text: w.text, start: round(start), end: round(end) };
  });
  return { ...cue, text: clean, words: ordered };
}

/** Nombre de sous-titres dont le texte diffère de la transcription d'origine. */
export function editedCount(cues: SubtitleCue[], original: SubtitleCue[]): number {
  return cues.filter((c) => {
    const o = original.find((x) => Math.abs(x.start - c.start) < 0.01 && Math.abs(x.end - c.end) < 0.01);
    return !o || o.text.replace(/\s+/g, " ").trim() !== c.text.replace(/\s+/g, " ").trim();
  }).length;
}
