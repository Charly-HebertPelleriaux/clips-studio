/**
 * Lecture du son d'un passage de la vidéo, dans le navigateur (Mediabunny + WebCodecs), à sa
 * qualité d'origine (fréquence d'échantillonnage décodée), canaux mélangés en mono pour
 * l'analyse. Rien n'est envoyé nulle part ; le fichier n'est jamais modifié.
 *
 * Même décodeur que l'export : les échantillons analysés sont ceux qui seront coupés.
 *
 * Au passage, chaque canal peut être mesuré pour le volume harmonisé (`meter`,
 * lib/audio/level.ts) : même lecture, aucun décodage en plus.
 */
import type { LevelMeter } from "../audio/level";
import type { Pcm } from "./quality";
import { repairAacTrack } from "../video/aac-config";

const aborted = () => new DOMException("Analyse annulée", "AbortError");

/**
 * Son mono de [start, end] (secondes de la vidéo source) ; null si la vidéo n'a pas de son ou si
 * le navigateur ne sait pas le décoder.
 */
export async function readClipAudio(file: Blob, start: number, end: number, signal?: AbortSignal, meter?: LevelMeter): Promise<Pcm | null> {
  const m = await import("mediabunny");
  const input = new m.Input({ formats: m.ALL_FORMATS, source: new m.BlobSource(file) });
  try {
    const track = await input.getPrimaryAudioTrack();
    repairAacTrack(track);
    if (!track || !(await track.canDecode())) return null;
    const sink = new m.AudioSampleSink(track);
    const from = Math.max(0, start);
    let rate = 0;
    let data = new Float32Array(0);
    let tmp = new Float32Array(0);
    let got = 0;
    for await (const sample of sink.samples(from, end)) {
      try {
        if (signal?.aborted) throw aborted();
        if (!rate) {
          rate = sample.sampleRate;
          data = new Float32Array(Math.max(1, Math.round((end - from) * rate)));
        }
        const n = sample.numberOfFrames;
        const channels = sample.numberOfChannels;
        if (tmp.length < n) tmp = new Float32Array(n);
        const offset = Math.round((sample.timestamp - from) * rate);
        for (let c = 0; c < channels; c++) {
          sample.copyTo(tmp, { planeIndex: c, format: "f32-planar", frameCount: n });
          meter?.add(c, sample.timestamp, tmp, n, rate);
          for (let i = 0; i < n; i++) {
            const at = offset + i;
            if (at >= 0 && at < data.length) data[at] += tmp[i] / channels;
          }
        }
        got += n;
      } finally {
        sample.close();
      }
    }
    if (!got || !rate) return null;
    return { data, sampleRate: rate, start: from };
  } finally {
    input.dispose();
  }
}
