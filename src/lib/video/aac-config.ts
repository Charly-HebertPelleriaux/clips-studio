/**
 * Certains MP4 déclarent une piste AAC sans sa configuration (esds vide) : mediabunny refuse
 * alors de la décoder (« AAC description must be at least 2 bytes long »). FFmpeg suppose
 * dans ce cas de l'AAC-LC ; on fait de même en reconstruisant l'AudioSpecificConfig.
 */
import type { InputAudioTrack } from "mediabunny";

const AAC_RATES = [96000, 88200, 64000, 48000, 44100, 32000, 24000, 22050, 16000, 12000, 11025, 8000, 7350];

/** AudioSpecificConfig AAC-LC (2 octets) ; null si la fréquence ou les canaux ne s'y prêtent pas. */
export function aacLcConfig(sampleRate: number, channels: number): Uint8Array | null {
  const rate = AAC_RATES.indexOf(sampleRate);
  const config = channels === 8 ? 7 : channels;
  if (rate < 0 || !(config >= 1 && config <= 7)) return null;
  // objectType (5 bits) = 2 · fréquence (4 bits) · canaux (4 bits) · 3 bits à 0
  return new Uint8Array([(2 << 3) | (rate >> 1), ((rate & 1) << 7) | (config << 3)]);
}

/** Complète la configuration d'une piste AAC qui n'en a pas ; sans effet sinon. */
export function repairAacTrack(track: InputAudioTrack | null): void {
  // shortcut: passe par l'interne de mediabunny (lecteur MP4), à retirer s'il gère ce cas lui-même.
  const backing = (track as unknown as { _backing?: { internalTrack?: { info?: InternalInfo }; decoderConfigPromise?: unknown } } | null)?._backing;
  const info = backing?.internalTrack?.info;
  if (!backing || info?.codec !== "aac" || info.aacCodecInfo?.isMpeg2 || (info.codecDescription?.byteLength ?? 0) >= 2) return;
  const description = aacLcConfig(info.sampleRate, info.numberOfChannels);
  if (!description) return;
  info.codecDescription = description;
  backing.decoderConfigPromise = null;
}

interface InternalInfo {
  codec: string | null;
  sampleRate: number;
  numberOfChannels: number;
  codecDescription: Uint8Array | null;
  aacCodecInfo?: { isMpeg2: boolean } | null;
}
