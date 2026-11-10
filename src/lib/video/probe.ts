/**
 * Lecture des informations d'une vidéo locale, sans l'envoyer nulle part.
 * Mediabunny n'est chargé qu'au moment où on en a besoin (page d'accueil plus légère).
 */

import { MIN_CLIP_SECONDS } from "@/lib/edit-plan";

export interface VideoInfo {
  duration: number;
  /** Dimensions affichées (rotation des vidéos de téléphone déjà prise en compte). */
  width: number;
  height: number;
  hasAudio: boolean;
}

export class VideoReadError extends Error {}

export async function probeVideo(file: File): Promise<VideoInfo> {
  const { Input, ALL_FORMATS, BlobSource } = await import("mediabunny");
  const input = new Input({ formats: ALL_FORMATS, source: new BlobSource(file) });
  try {
    let videoTrack;
    try {
      videoTrack = await input.getPrimaryVideoTrack();
    } catch {
      throw new VideoReadError(
        "Ce fichier n'est pas une vidéo lisible. Formats conseillés : MP4, MOV ou WebM.",
      );
    }
    if (!videoTrack) {
      throw new VideoReadError("Ce fichier ne contient pas de piste vidéo.");
    }

    const [duration, width, height, audioTrack] = await Promise.all([
      input.computeDuration(),
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      input.getPrimaryAudioTrack(),
    ]);

    if (!(duration > 0)) {
      throw new VideoReadError("Impossible de lire la durée de cette vidéo.");
    }
    if (duration < MIN_CLIP_SECONDS) {
      throw new VideoReadError(`Vidéo trop courte : un clip doit durer au moins ${MIN_CLIP_SECONDS} s.`);
    }

    return { duration, width, height, hasAudio: audioTrack !== null };
  } finally {
    // Libère le lecteur (et ses décodeurs) : sinon chaque vidéo analysée en garde un ouvert.
    input.dispose();
  }
}
