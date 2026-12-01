"use client";

import { useEffect, useState } from "react";
import { button } from "@/components/ui/button";
import EnhanceLab from "./EnhanceLab";
import MontageLab from "./MontageLab";
import ReactionLab from "./ReactionLab";
import SoundLab from "./SoundLab";
import VisualLab from "./VisualLab";

/**
 * Diagnostic : teste directement les encodeurs du navigateur (WebCodecs).
 * Sert à comprendre pourquoi un export échoue sur un navigateur donné.
 */

const AVC = [
  ["avc1.640028", "High 4.0"],
  ["avc1.64001f", "High 3.1"],
  ["avc1.4d0028", "Main 4.0"],
  ["avc1.4d001f", "Main 3.1"],
  ["avc1.42e028", "Baseline contrainte 4.0"],
  ["avc1.42e01f", "Baseline contrainte 3.1"],
  ["avc1.42001f", "Baseline 3.1"],
] as const;
const SIZES = [
  [720, 1280],
  [1080, 1920],
] as const;
const OTHER_VIDEO = [
  ["vp09.00.40.08", "VP9"],
  ["av01.0.08M.08", "AV1"],
] as const;

type Line = { test: string; result: string };

async function videoSupported(codec: string, width: number, height: number, extra: Record<string, unknown> = {}) {
  try {
    const r = await VideoEncoder.isConfigSupported({ codec, width, height, bitrate: 5_000_000, framerate: 30, ...extra });
    return r.supported ? "oui" : "non";
  } catch (e) {
    return `erreur (${(e as Error).name})`;
  }
}

async function audioSupported(codec: string, sampleRate: number, numberOfChannels: number) {
  try {
    const r = await AudioEncoder.isConfigSupported({ codec, sampleRate, numberOfChannels, bitrate: 96_000 });
    return r.supported ? "oui" : "non";
  } catch (e) {
    return `erreur (${(e as Error).name})`;
  }
}

async function runDiagnostic(onLine: (l: Line) => void) {
  onLine({ test: "Navigateur", result: navigator.userAgent });
  const hasVideo = typeof VideoEncoder !== "undefined";
  const hasAudio = typeof AudioEncoder !== "undefined";
  onLine({ test: "VideoEncoder / AudioEncoder", result: `${hasVideo ? "oui" : "non"} / ${hasAudio ? "oui" : "non"}` });
  if (hasVideo) {
    for (const [w, h] of SIZES) {
      for (const [codec, name] of AVC) {
        onLine({ test: `H.264 ${name} (${codec}) ${w}×${h}`, result: await videoSupported(codec, w, h) });
      }
      onLine({
        test: `H.264 High 4.0 ${w}×${h}, format avc`,
        result: await videoSupported("avc1.640028", w, h, { avc: { format: "avc" } }),
      });
      onLine({
        test: `H.264 Baseline contrainte 3.1 ${w}×${h}, encodage logiciel`,
        result: await videoSupported("avc1.42e01f", w, h, { hardwareAcceleration: "prefer-software" }),
      });
      for (const [codec, name] of OTHER_VIDEO) {
        onLine({ test: `${name} ${w}×${h}`, result: await videoSupported(codec, w, h) });
      }
    }
    try {
      const m = await import("mediabunny");
      for (const [w, h] of SIZES) {
        onLine({ test: `Mediabunny canEncodeVideo avc ${w}×${h}`, result: (await m.canEncodeVideo("avc", { width: w, height: h })) ? "oui" : "non" });
      }
    } catch (e) {
      onLine({ test: "Mediabunny", result: `erreur (${(e as Error).message})` });
    }
  }
  if (hasAudio) {
    onLine({ test: "AAC 48 kHz stéréo", result: await audioSupported("mp4a.40.2", 48000, 2) });
    onLine({ test: "AAC 44,1 kHz mono", result: await audioSupported("mp4a.40.2", 44100, 1) });
    onLine({ test: "Opus 48 kHz mono", result: await audioSupported("opus", 48000, 1) });
    onLine({ test: "Opus 16 kHz mono", result: await audioSupported("opus", 16000, 1) });
  }
  onLine({ test: "Mémoire annoncée", result: String((navigator as Navigator & { deviceMemory?: number }).deviceMemory ?? "inconnue") });
}

export default function Diagnostic() {
  const [lines, setLines] = useState<Line[]>([]);
  const [done, setDone] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    const acc: Line[] = [];
    runDiagnostic((l) => {
      acc.push(l);
      setLines([...acc]);
    }).finally(() => setDone(true));
  }, []);

  const report = lines.map((l) => `${l.test} : ${l.result}`).join("\n");

  return (
    <main data-theme="dark" className="mx-auto min-h-screen w-full max-w-5xl bg-canvas px-4 py-10 text-fg sm:px-6">
      <h1 className="font-display text-heading font-semibold tracking-tight">Diagnostic du navigateur</h1>
      <p className="mt-2 text-body text-muted">
        Ce que ce navigateur sait encoder pour l&apos;export. Rien n&apos;est envoyé : copiez le rapport et collez-le
        dans la conversation.
      </p>
      <button
        type="button"
        disabled={!done}
        onClick={() =>
          navigator.clipboard.writeText(report).then(
            () => setCopied(true),
            () => setCopied(false),
          )
        }
        className={button("primary", "md", "mt-6")}
      >
        {done ? (copied ? "Rapport copié" : "Copier le rapport") : "Tests en cours…"}
      </button>
      <table className="mt-6 w-full text-left text-ui">
        <tbody>
          {lines.map((l) => (
            <tr key={l.test} className="border-b border-line align-top">
              <td className="py-1.5 pr-4 text-muted">{l.test}</td>
              <td className={`py-1.5 font-medium ${l.result === "oui" ? "text-success" : l.result === "non" ? "text-danger" : ""}`}>
                {l.result}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <textarea readOnly value={report} rows={6} aria-label="Rapport" className="mt-6 w-full rounded-field border border-line bg-raised/60 p-3 text-caption text-muted" />
      <MontageLab />
      <EnhanceLab />
      <SoundLab />
      <ReactionLab />
      <VisualLab />
    </main>
  );
}
