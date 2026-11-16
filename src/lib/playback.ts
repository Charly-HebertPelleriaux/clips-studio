/**
 * Un seul aperçu joue à la fois (audit du 15 novembre 2026).
 *
 * Page Résultats : chaque carte a son lecteur. Avant, lancer une carte n'arrêtait pas la
 * précédente (plusieurs sons mélangés), et Espace ne faisait rien. Ici :
 * - lancer un aperçu met en pause celui qui jouait ;
 * - Espace commande l'aperçu « courant » : le dernier lancé, sinon le premier de la page.
 */

export interface Preview {
  /** Lecteur de l'aperçu (vidéo cachée sous le dessin). */
  media: HTMLMediaElement;
  /** Lecture / pause, avec les règles de la carte (reprise au début du clip…). */
  toggle: () => void;
}

const previews: Preview[] = [];
let current: Preview | null = null;

/** Inscrit un aperçu de la page ; renvoie la fonction qui le retire. */
export function registerPreview(preview: Preview): () => void {
  previews.push(preview);
  return () => {
    const i = previews.indexOf(preview);
    if (i >= 0) previews.splice(i, 1);
    if (current === preview) current = null;
  };
}

/** Cet aperçu commence à jouer : les autres s'arrêtent. */
export function claimPlayback(media: HTMLMediaElement): void {
  for (const p of previews) if (p.media !== media && !p.media.paused) p.media.pause();
  current = previews.find((p) => p.media === media) ?? current;
}

/** Aperçu que commande Espace : celui qui joue, le dernier lancé, sinon le premier. */
export function currentPreview(): Preview | null {
  return previews.find((p) => !p.media.paused) ?? (current && previews.includes(current) ? current : previews[0] ?? null);
}
