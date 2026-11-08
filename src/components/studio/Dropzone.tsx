"use client";

import { useRef, useState } from "react";

interface Props {
  onFile: (file: File) => void;
  onSample: () => void;
  loading: boolean;
  error: string | null;
}

/** Zone d'import : glisser-déposer, bouton de sélection, ou vidéo de test. */
export default function Dropzone({ onFile, onSample, loading, error }: Props) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);

  return (
    <div className="mx-auto flex max-w-2xl flex-col items-center px-6 py-16 text-center">
      <div
        onDragOver={(e) => {
          e.preventDefault();
          setOver(true);
        }}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          const file = e.dataTransfer.files[0];
          if (file) onFile(file);
        }}
        className={`w-full rounded-3xl border-2 border-dashed px-8 py-16 transition ${
          over ? "border-accent bg-accent/10" : "border-edge bg-panel"
        }`}
      >
        <div className="mx-auto mb-6 grid h-14 w-14 place-items-center rounded-2xl bg-panel-2 text-2xl">
          ⬆
        </div>
        <h1 className="font-display text-2xl font-bold">Importez votre vidéo</h1>
        <p className="mt-2 text-dim">
          Glissez-déposez un fichier ici. Il reste sur votre ordinateur : rien n&apos;est envoyé.
        </p>
        <button
          type="button"
          disabled={loading}
          onClick={() => inputRef.current?.click()}
          className="mt-8 rounded-full bg-accent px-6 py-3 font-semibold text-accent-ink transition hover:brightness-105 disabled:opacity-60"
        >
          {loading ? "Lecture de la vidéo…" : "Choisir un fichier"}
        </button>
        <input
          ref={inputRef}
          type="file"
          accept="video/*,.mp4,.mov,.webm,.mkv"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) onFile(file);
            e.target.value = "";
          }}
        />
        <p className="mt-4 text-xs text-dim">MP4, MOV ou WebM conseillés</p>
      </div>

      {error && (
        <p role="alert" className="mt-6 rounded-xl bg-red-500/15 px-4 py-3 text-sm text-red-300">
          {error}
        </p>
      )}

      <button
        type="button"
        disabled={loading}
        onClick={onSample}
        className="mt-8 text-sm text-dim underline decoration-edge underline-offset-4 hover:text-white disabled:opacity-60"
      >
        Pas de vidéo sous la main ? Essayer avec la vidéo de test (1 min)
      </button>
    </div>
  );
}
