/**
 * Sous-titres d'un clip au format SRT (SubRip), pour les récupérer sans la vidéo.
 *
 * Le fichier reprend exactement ce que montre le montage :
 * - les mêmes « pages » que l'aperçu et l'export (captionPages : phrase en classique, 3 mots en
 *   karaoké et en viral), avec le même texte nettoyé (cleanWords) et les corrections faites à la main ;
 * - les mots retirés avec les hésitations n'y sont pas (displayClip) ;
 * - les instants sont ceux du clip MONTÉ : 0 = première image du clip, passages retirés (silences,
 *   hésitations) exclus (sourceToOutput) ;
 * - seuls les sous-titres visibles entre le début et la fin du clip, dans l'ordre, sans
 *   chevauchement ni instant négatif.
 * Rien n'est recalculé ni envoyé : les mots horodatés de la transcription suffisent (aucun appel IA).
 * Fonctions pures (tests/srt.test.ts).
 */
import type { Clip } from "./edit-plan";
import { displayClip, needsTightening, outputDuration, sourceToOutput } from "./tighten";
import { captionPages } from "./video/overlays";

/** Un sous-titre du fichier : instants en secondes depuis le début du clip monté. */
export interface SrtCue {
  start: number;
  end: number;
  text: string;
}

/** Sous ce temps (secondes), un sous-titre n'est pas visible (moins d'une image) : il est omis. */
const MIN_VISIBLE = 0.01;

/**
 * Texte sur une ligne, sans ce qui casserait le format (ligne vide, flèche « --> »). L'espace fine
 * des nombres (« 10 000 ») devient une espace insécable ordinaire, connue de tous les lecteurs.
 */
function srtText(text: string): string {
  return text
    .replace(/-->/g, "→")
    .replace(/\u202f/g, "\u00a0")
    .replace(/\s+/g, " ")
    .trim();
}

/**
 * Sous-titres du clip tels qu'affichés, en temps du clip monté.
 * Vide si le clip n'a pas de sous-titres (style « Aucun ») ou si tout le texte a été effacé.
 */
export function clipSrtCues(clip: Clip): SrtCue[] {
  const shown = displayClip(clip);
  const subtitles = shown.subtitles;
  if (!subtitles?.cues.length) return [];

  // Temps du clip monté, en millisecondes entières (même arrondi pour le début et la fin).
  const total = Math.round(outputDuration(shown) * 1000);
  const toMs = (t: number) => Math.min(total, Math.max(0, Math.round(sourceToOutput(shown, t) * 1000)));

  // Ordre de lecture ; à instant égal, l'ordre du clip (celui que suit l'aperçu).
  const cues = subtitles.cues
    .map((cue, i) => ({ cue, i }))
    .sort((a, b) => a.cue.start - b.cue.start || a.i - b.i);

  const out: { start: number; end: number; text: string }[] = [];
  let last = 0;
  for (const { cue } of cues) {
    for (const page of captionPages(cue, subtitles.style)) {
      const text = srtText(page.words.map((w) => w.text).join(" "));
      if (!text) continue;
      // Seulement ce qui est visible dans le clip.
      const from = Math.max(page.start, shown.start);
      const to = Math.min(page.end, shown.end);
      if (to <= from) continue;
      // Un sous-titre ne commence jamais avant la fin du précédent (l'aperçu garde le premier affiché).
      const start = Math.max(toMs(from), last);
      const end = toMs(to);
      if (end - start < MIN_VISIBLE * 1000) continue; // entièrement dans un passage retiré
      out.push({ start, end, text });
      last = end;
    }
  }
  return out.map((c) => ({ start: c.start / 1000, end: c.end / 1000, text: c.text }));
}

/** « 00:01:02,345 » : heures, minutes, secondes, virgule, millisecondes. */
export function formatSrtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (n: number, w = 2) => String(n).padStart(w, "0");
  const h = Math.floor(ms / 3_600_000);
  const m = Math.floor(ms / 60_000) % 60;
  const s = Math.floor(ms / 1000) % 60;
  return `${pad(h)}:${pad(m)}:${pad(s)},${pad(ms % 1000, 3)}`;
}

/**
 * Texte du fichier SRT : blocs numérotés à partir de 1, séparés par une ligne vide, fins de ligne
 * Windows (CRLF : lues par tous les lecteurs et logiciels de montage).
 */
export function buildSrt(cues: readonly SrtCue[]): string {
  return cues
    .map((c, i) => `${i + 1}\r\n${formatSrtTime(c.start)} --> ${formatSrtTime(c.end)}\r\n${c.text}\r\n`)
    .join("\r\n");
}

/**
 * Fichier prêt à télécharger, en UTF-8 avec BOM : les accents restent justes aussi dans les
 * logiciels Windows qui, sans BOM, lisent le fichier dans un autre encodage.
 */
export function srtBlob(text: string): Blob {
  return new Blob(["﻿", text], { type: "application/x-subrip;charset=utf-8" });
}

/**
 * Peut-on exporter les sous-titres de ce clip maintenant ?
 * - none : pas de sous-titres affichés (style « Aucun » ou texte effacé) ;
 * - pending : les silences et hésitations à retirer sont en cours de calcul (les instants vont changer) ;
 * - ready : oui.
 */
export function srtStatus(clip: Clip): "none" | "pending" | "ready" {
  if (clip.tighten?.enabled && needsTightening(clip)) return "pending";
  return clipSrtCues(clip).length ? "ready" : "none";
}
