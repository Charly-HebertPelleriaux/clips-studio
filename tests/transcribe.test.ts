import assert from "node:assert/strict";
import { test } from "node:test";
import type { AudioChunk, ExtractAudioOptions } from "../src/lib/video/extract-audio";

// Projet Supabase fictif : la transcription se croit configurée (aucun appel réseau réel, fetch est remplacé).
process.env.NEXT_PUBLIC_SUPABASE_URL = "https://exemple.supabase.co";
process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY = "sb_publishable_test";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Extraction factice : `n` tranches de 600 s, chacune « extraite » en `ms` millisecondes. */
function fakeExtract(n: number, ms: number, log: string[]) {
  return async (_file: File, options: ExtractAudioOptions = {}): Promise<AudioChunk[]> => {
    const chunks: AudioChunk[] = [];
    for (let i = 0; i < n; i++) {
      await sleep(ms);
      if (options.signal?.aborted) {
        log.push(`extraction arrêtée avant ${i}`);
        throw new Error("extraction annulée");
      }
      const chunk: AudioChunk = {
        index: i,
        start: i * 600,
        end: Math.min(n * 600, (i + 1) * 600 + 2),
        blob: new Blob([new Uint8Array(10)]),
        mimeType: "audio/webm",
        extension: "webm",
      };
      chunks.push(chunk);
      log.push(`extrait ${i}`);
      options.onChunk?.(chunk, { duration: n * 600, count: n });
    }
    return chunks;
  };
}

function fakeFetch(log: string[], { failAt = -1, ms = 25 } = {}) {
  let inFlight = 0;
  let calls = 0;
  return {
    maxInFlight: 0,
    fetch: async function (this: { maxInFlight: number }, _url: string | URL | Request, init?: RequestInit) {
      const n = calls++;
      inFlight++;
      this.maxInFlight = Math.max(this.maxInFlight, inFlight);
      log.push(`envoi ${n}`);
      await sleep(ms);
      inFlight--;
      assert.ok(init?.body instanceof FormData);
      if (n === failAt) return new Response(JSON.stringify({ error: "refusé" }), { status: 400 });
      const words = [{ word: ` mot${n}`, start: 1, end: 1.4 }];
      return new Response(JSON.stringify({ language: "french", words, segments: [{ start: 0, end: 2, noSpeech: 0, text: `mot${n}` }] }), {
        status: 200,
      });
    },
  };
}

test("transcription : chaque tranche part pendant que la suivante s'extrait, un envoi à la fois, dans l'ordre", async () => {
  const { transcribeFile } = await import("../src/lib/ai/transcribe");
  const log: string[] = [];
  const mock = fakeFetch(log);
  const original = globalThis.fetch;
  globalThis.fetch = mock.fetch.bind(mock) as typeof fetch;
  try {
    const file = new File([new Uint8Array(1)], "video-a.mp4", { lastModified: 1 });
    const result = await transcribeFile(file, { extract: fakeExtract(3, 40, log) });
    // Le premier envoi a lieu avant la fin de l'extraction de la dernière tranche.
    assert.ok(log.indexOf("envoi 0") < log.indexOf("extrait 2"), log.join(" | "));
    assert.equal(mock.maxInFlight, 1, "un seul envoi à la fois");
    assert.deepEqual(
      result.words.map((w) => [w.text, w.start]),
      [
        ["mot0", 1],
        ["mot1", 601],
        ["mot2", 1201],
      ],
    );
  } finally {
    globalThis.fetch = original;
  }
});

test("transcription : un envoi refusé arrête l'extraction et son erreur est rapportée", async () => {
  const { transcribeFile, TranscriptionError } = await import("../src/lib/ai/transcribe");
  const log: string[] = [];
  const mock = fakeFetch(log, { failAt: 0, ms: 5 });
  const original = globalThis.fetch;
  globalThis.fetch = mock.fetch.bind(mock) as typeof fetch;
  try {
    const file = new File([new Uint8Array(1)], "video-b.mp4", { lastModified: 2 });
    await assert.rejects(transcribeFile(file, { extract: fakeExtract(4, 30, log) }), (e) => e instanceof TranscriptionError);
    assert.ok(log.some((l) => l.startsWith("extraction arrêtée")), log.join(" | "));
    assert.ok(!log.includes("extrait 3"), "la suite n'est pas extraite");
  } finally {
    globalThis.fetch = original;
  }
});

test("contexte de la tranche suivante : fin de la parole d'avant le chevauchement, sans passage suspect", async () => {
  const { chunkPrompt } = await import("../src/lib/ai/transcript");
  const prev = {
    start: 0,
    end: 602,
    language: "fr",
    words: [
      { word: " Bonjour", start: 590, end: 590.5 },
      { word: " Lucie.", start: 591, end: 591.5 },
      { word: " Merci.", start: 595, end: 595.4 },
      { word: " Ensuite", start: 600.5, end: 601 },
    ],
    segments: [
      { start: 589, end: 592, noSpeech: 0.1, text: "Bonjour Lucie." },
      { start: 594, end: 596, noSpeech: 0.95, text: "Merci." },
      { start: 600, end: 602, noSpeech: 0.1, text: "Ensuite" },
    ],
  };
  assert.equal(chunkPrompt(prev, 600), "Bonjour Lucie.", "silence et chevauchement exclus");
  assert.equal(chunkPrompt(prev, 600, 8), "Lucie.", "les mots les plus récents d'abord, coupés au mot");
});
