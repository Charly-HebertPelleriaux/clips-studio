"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import Dropzone from "@/components/studio/Dropzone";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import { ASPECT_RATIOS, type AspectRatio } from "@/lib/edit-plan";
import { LANGUAGE_CHOICES, type LanguageChoice } from "@/lib/languages";
import { formatTime } from "@/lib/time";
import { useProject } from "@/state/project";
import { useVideoLoader } from "@/state/useVideoLoader";

/**
 * Étape 1 du parcours : choisir la vidéo.
 * Les réglages ont des valeurs par défaut : on peut déposer un fichier
 * sans rien toucher et arriver directement dans le studio.
 */
export default function ImportPanel() {
  const router = useRouter();
  const { state, setLanguage, setDefaultAspect } = useProject();
  const { loading, error, loadFile, loadSample } = useVideoLoader(() => router.push("/studio"));
  const { source, clips } = state;

  return (
    <main className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <h1 className="font-display text-3xl font-extrabold tracking-tight">{t.import.title}</h1>
      <p className="mt-2 text-dim">{t.import.subtitle}</p>

      {source && (
        <div className="mt-6 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-accent/40 bg-accent/10 px-5 py-4">
          <p className="min-w-0 text-sm">
            <span className="font-semibold">Projet en cours :</span>{" "}
            <span className="text-white">{source.file.name}</span>
            <span className="text-dim">
              {" "}
              · {formatTime(source.info.duration, false)} · {clips.length} extrait
              {clips.length > 1 ? "s" : ""}
            </span>
          </p>
          <Link
            href="/studio"
            className="rounded-full bg-accent px-4 py-2 text-sm font-semibold text-accent-ink hover:brightness-105"
          >
            Continuer le montage →
          </Link>
        </div>
      )}

      <div className="mt-8 grid gap-6 sm:grid-cols-2">
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-dim">
            {t.import.languageLabel}
          </h2>
          <Segmented<LanguageChoice>
            label={t.import.languageLabel}
            options={LANGUAGE_CHOICES}
            value={state.language}
            onChange={setLanguage}
          />
          <p className="mt-2 text-xs text-dim">{t.import.languageHint}</p>
        </section>
        <section>
          <h2 className="mb-2 text-xs font-semibold uppercase tracking-wider text-dim">
            {t.import.aspectLabel}
          </h2>
          <Segmented<AspectRatio>
            label={t.import.aspectLabel}
            options={(Object.keys(ASPECT_RATIOS) as AspectRatio[]).map((a) => ({
              value: a,
              label: a,
              hint: ASPECT_RATIOS[a].hint,
            }))}
            value={state.defaultAspect}
            onChange={setDefaultAspect}
          />
          <p className="mt-2 text-xs text-dim">{t.import.aspectHint}</p>
        </section>
      </div>

      <div className="mt-8">
        <Dropzone onFile={loadFile} onSample={loadSample} loading={loading} error={error} />
      </div>
    </main>
  );
}
