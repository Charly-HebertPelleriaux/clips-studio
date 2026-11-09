"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconSparkle } from "@/components/ui/icons";
import { framingFromFaces } from "@/lib/ai/faces";
import type { Clip } from "@/lib/edit-plan";
import { detectFaces, type FaceDetectionProgress } from "@/lib/video/face-detection";
import SignInPrompt from "@/components/auth/SignInPrompt";
import { useAuth } from "@/state/auth";
import { useProject } from "@/state/project";

type Status =
  | { kind: "idle" }
  | { kind: "running"; progress: FaceDetectionProgress }
  | { kind: "done"; text: string; warn: boolean }
  | { kind: "error"; message: string };

const plural = (n: number, word: string) => `${n} ${word}${n > 1 ? "s" : ""}`;

/**
 * « Cadrage automatique » : repère les visages de l'extrait (dans le navigateur, rien n'est envoyé)
 * et place des points de cadrage qui suivent la personne principale. Ils restent modifiables à la main.
 */
export default function AutoFraming({ clip, onChange }: { clip: Clip; onChange: (patch: Partial<Clip>) => void }) {
  const { state } = useProject();
  const { status: account, offer } = useAuth();
  const file = state.source?.file;
  const [status, setStatus] = useState<Status>({ kind: "idle" });
  const controller = useRef<AbortController | null>(null);

  // Autre extrait, autres bornes ou autre format : le résultat ne s'appliquerait plus.
  const target = `${clip.id}|${clip.start}|${clip.end}|${clip.aspect}`;
  useEffect(() => {
    controller.current?.abort();
    controller.current = null;
    setStatus({ kind: "idle" });
  }, [target]);
  useEffect(() => () => controller.current?.abort(), []);

  const run = async () => {
    if (!file || controller.current) return;
    const ctrl = new AbortController();
    controller.current = ctrl;
    setStatus({ kind: "running", progress: { step: "loading", progress: 0 } });
    let lastPct = -1;
    try {
      const found = await detectFaces(file, clip.start, clip.end, {
        signal: ctrl.signal,
        onProgress: (progress) => {
          const pct = Math.floor(progress.progress * 100);
          if (pct === lastPct && progress.step === "analysis") return;
          lastPct = pct;
          setStatus({ kind: "running", progress });
        },
      });
      if (ctrl.signal.aborted) return;
      const result = framingFromFaces(found.samples, {
        srcWidth: found.width,
        srcHeight: found.height,
        aspect: clip.aspect,
        start: clip.start,
        end: clip.end,
      });
      const time = `${found.seconds.toFixed(1).replace(".", ",")} s`;
      if (!result.ok) {
        setStatus({
          kind: "done",
          warn: true,
          text:
            result.reason === "no-face"
              ? `Aucun visage net dans cet extrait : cadrage inchangé (${time}).`
              : "La vidéo a déjà ce format : rien à recadrer.",
        });
        return;
      }
      onChange({ framing: result.framing });
      const seen = Math.round(result.coverage * 100);
      setStatus({
        kind: "done",
        warn: seen < 60,
        text:
          (result.moves === 0
            ? "Visage repéré : cadre centré sur lui."
            : `Visage suivi : ${plural(result.moves, "déplacement")} du cadre.`) +
          ` Visible sur ${seen} % de l'extrait (${time}).`,
      });
    } catch (e) {
      if (ctrl.signal.aborted) return;
      console.error(e);
      setStatus({
        kind: "error",
        message: e instanceof Error && e.message ? e.message : "Le repérage des visages a échoué.",
      });
    } finally {
      if (controller.current === ctrl) controller.current = null;
    }
  };

  const cancel = () => {
    controller.current?.abort();
    controller.current = null;
    setStatus({ kind: "idle" });
  };

  if (account !== "signed-in") {
    return (
      <div className="mt-3">
        <SignInPrompt
          text="Cadrage automatique sur les visages : réservé aux comptes (gratuits)."
          reason="Connectez-vous (gratuit) pour utiliser le cadrage automatique."
        />
      </div>
    );
  }

  if (offer && !offer.autoFraming) {
    return (
      <p className="mt-3 text-[13px] text-subtle">
        Cadrage automatique sur les visages : inclus dans l&apos;offre Premium.{" "}
        <Link href="/offres" className="font-medium text-fg underline decoration-line-strong underline-offset-2 hover:decoration-fg">
          Voir les offres
        </Link>
      </p>
    );
  }

  if (status.kind === "running") {
    const { step, progress } = status.progress;
    const pct = Math.round(progress * 100);
    return (
      <div aria-live="polite" className="mt-3">
        <div className="flex items-center justify-between gap-3 text-[13px] text-muted">
          <span>{step === "loading" ? "Préparation du repérage des visages…" : "Repérage des visages…"}</span>
          {step === "analysis" && <span className="tabular-nums text-subtle">{pct} %</span>}
        </div>
        <div className="mt-1.5 h-1 overflow-hidden rounded-full bg-raised">
          <div
            className={`h-full rounded-full bg-accent transition-[width] duration-300 ${step === "loading" ? "animate-pulse" : ""}`}
            style={{ width: step === "loading" ? "8%" : `${pct}%` }}
          />
        </div>
        <button type="button" onClick={cancel} className={button("ghost", "sm", "mt-2 -ml-3")}>
          Annuler
        </button>
      </div>
    );
  }

  return (
    <div className="mt-3">
      <button type="button" onClick={run} disabled={!file} className={button("secondary", "sm")}>
        <IconSparkle className="h-3.5 w-3.5" />
        Cadrage automatique
      </button>
      {status.kind === "done" && (
        <p aria-live="polite" className={`mt-1.5 text-xs ${status.warn ? "text-warning" : "text-muted"}`}>
          {status.text}
        </p>
      )}
      {status.kind === "error" && (
        <p role="alert" className="mt-1.5 flex items-start gap-1.5 text-xs text-danger">
          <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
          {status.message}
        </p>
      )}
      {status.kind === "idle" && (
        <p className="mt-1.5 text-xs text-subtle">
          Suit le visage principal. L&apos;analyse se fait sur votre ordinateur : rien n&apos;est envoyé.
        </p>
      )}
    </div>
  );
}
