"use client";

import { useEffect, useRef, useState } from "react";
import { IconMic } from "@/components/ui/icons";
import { getUiLanguage, section } from "@/i18n";

const tx = section("composer");

/** Reconnaissance vocale du navigateur (Web Speech API, absente des types DOM de TypeScript). */
interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  onresult: ((e: { resultIndex: number; results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((e: { error: string }) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
}
type RecognitionCtor = new () => Recognition;
const recognitionCtor = (): RecognitionCtor | null => {
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition ?? null;
};

/**
 * Saisie vocale de la consigne : dictée par le navigateur (Chrome, Edge, Safari), texte ajouté au
 * cadre. Masqué si le navigateur ne sait pas faire (Firefox). Un clic lance, un clic arrête.
 */
export default function VoiceButton({
  disabled = false,
  onText,
  onError,
}: {
  disabled?: boolean;
  onText: (text: string) => void;
  onError: (message: string) => void;
}) {
  // Connu seulement dans le navigateur : rien au premier affichage (pas d'écart avec le rendu serveur).
  const [supported, setSupported] = useState(false);
  const [listening, setListening] = useState(false);
  const rec = useRef<Recognition | null>(null);

  useEffect(() => {
    setSupported(recognitionCtor() !== null);
    return () => rec.current?.stop();
  }, []);

  if (!supported) return null;

  const toggle = () => {
    if (listening) return rec.current?.stop();
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const r = new Ctor();
    r.lang = getUiLanguage() === "en" ? "en-US" : "fr-FR";
    r.interimResults = false;
    r.continuous = false;
    r.onresult = (e) => {
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const text = e.results[i][0]?.transcript.trim();
        if (e.results[i].isFinal && text) onText(text);
      }
    };
    r.onerror = (e) => {
      // « no-speech » / « aborted » : rien d'anormal, la dictée s'arrête simplement.
      if (e.error === "not-allowed" || e.error === "service-not-allowed") onError(tx.voiceDenied);
      else if (e.error !== "no-speech" && e.error !== "aborted") onError(tx.voiceFailed);
    };
    r.onend = () => {
      setListening(false);
      rec.current = null;
    };
    rec.current = r;
    try {
      r.start();
      setListening(true);
    } catch {
      onError(tx.voiceFailed);
    }
  };

  return (
    <button
      type="button"
      onClick={toggle}
      disabled={disabled}
      aria-pressed={listening}
      aria-label={listening ? tx.voiceStop : tx.voice}
      title={listening ? tx.voiceStop : tx.voice}
      className={`relative grid h-9 w-9 shrink-0 place-items-center rounded-full transition-colors disabled:opacity-40 ${
        listening ? "bg-accent/15 text-accent" : "text-muted hover:bg-raised hover:text-fg"
      }`}
    >
      {listening && <span aria-hidden className="absolute inset-0 animate-ping rounded-full bg-accent/20 motion-reduce:hidden" />}
      <IconMic className="relative h-[18px] w-[18px]" />
    </button>
  );
}
