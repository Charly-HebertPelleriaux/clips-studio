"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { button, iconButton } from "@/components/ui/button";
import { IconArrowRight, IconClose, IconFilm } from "@/components/ui/icons";
import { findMatching } from "@/lib/project-history";
import { formatTime } from "@/lib/time";
import { useProject } from "@/state/project";

/**
 * Vidéos passées par « Analyser les vidéos » pendant cette visite (page d'accueil).
 * On en ouvre une à la fois dans le studio ; les autres attendent ici.
 */
export default function ImportedVideos() {
  const router = useRouter();
  const { imports, removeImport, open, state, busy, history } = useProject();
  if (imports.length === 0) return null;

  const readable = imports.filter((v) => v.status === "ok").length;

  return (
    <section className="mt-8 text-left animate-fade-in" aria-labelledby="imports-title">
      <h2 id="imports-title" className="font-display text-base font-bold">
        Vidéos analysées <span className="font-medium text-subtle">{readable}</span>
      </h2>
      <p className="mt-0.5 text-[13px] text-muted">
        Ouvrez-en une pour la monter. Elles restent disponibles ici jusqu&apos;à la fermeture de l&apos;onglet.
      </p>

      <ul className="mt-3 divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface">
        {imports.map((v) => {
          const current = state.source?.file === v.file;
          const saved = v.status === "ok" ? findMatching(history, v.file, v.info.duration) : null;
          return (
            <li key={v.id} className={`flex items-center gap-3 px-3 py-2.5 sm:px-4 ${current ? "bg-accent/[0.06]" : ""}`}>
              <span
                className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${
                  v.status === "ok" ? "border border-line bg-raised text-muted" : "bg-danger/10 text-danger"
                }`}
              >
                <IconFilm />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-fg" title={v.file.name}>
                  {v.file.name}
                </p>
                {v.status === "ok" ? (
                  <p className="truncate text-xs tabular-nums text-subtle">
                    {formatTime(v.info.duration, false)} · {v.info.width}×{v.info.height}
                    {!v.info.hasAudio && " · sans son"}
                    {saved &&
                      ` · ${saved.clips.length} extrait${saved.clips.length > 1 ? "s" : ""} enregistré${
                        saved.clips.length > 1 ? "s" : ""
                      }`}
                  </p>
                ) : (
                  <p className="text-xs text-danger">{v.message}</p>
                )}
              </div>

              {v.status === "ok" &&
                (current ? (
                  <Link
                    href="/studio"
                    className={button("primary", "sm")}
                  >
                    Continuer
                    <IconArrowRight className="h-3.5 w-3.5" />
                  </Link>
                ) : (
                  <button
                    type="button"
                    disabled={busy}
                    title={busy ? "Un export est en cours" : undefined}
                    onClick={() => {
                      open({ file: v.file, info: v.info });
                      router.push("/studio");
                    }}
                    className={button("secondary", "sm")}
                  >
                    Ouvrir
                  </button>
                ))}
              {!current && (
                <button
                  type="button"
                  aria-label={`Retirer « ${v.file.name} » de la liste`}
                  title="Retirer de la liste"
                  onClick={() => removeImport(v.id)}
                  className={iconButton("sm")}
                >
                  <IconClose className="h-4 w-4" />
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </section>
  );
}
