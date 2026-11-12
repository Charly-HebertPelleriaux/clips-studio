/**
 * Lecture des informations d'une vidéo locale, sans l'envoyer nulle part.
 * Mediabunny n'est chargé qu'au moment où on en a besoin (page d'accueil plus légère).
 */

import { MIN_CLIP_SECONDS } from "@/lib/edit-plan";
import { t } from "../../i18n";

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
        t.errors.notVideo,
      );
    }
    if (!videoTrack) {
      throw new VideoReadError(t.errors.noTrack);
    }

    const [duration, width, height, audioTrack] = await Promise.all([
      input.computeDuration(),
      videoTrack.getDisplayWidth(),
      videoTrack.getDisplayHeight(),
      input.getPrimaryAudioTrack(),
    ]);

    if (!(duration > 0)) {
      throw new VideoReadError(t.errors.noDuration);
    }
    if (duration < MIN_CLIP_SECONDS) {
      throw new VideoReadError(t.errors.tooShort(MIN_CLIP_SECONDS));
    }

    return { duration, width, height, hasAudio: audioTrack !== null };
  } finally {
    // Libère le lecteur (et ses décodeurs) : sinon chaque vidéo analysée en garde un ouvert.
    input.dispose();
  }
}
