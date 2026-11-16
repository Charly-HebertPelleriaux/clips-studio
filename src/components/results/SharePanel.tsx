"use client";

/**
 * « Partager » d'un clip (fiche de la page Résultats ; bouton seul dans le studio) : la vidéo
 * exportée part directement vers le menu de partage du téléphone (TikTok, Instagram, YouTube,
 * messageries…), et le texte de publication se copie à part, pour être collé dans l'application.
 *
 * Deux étapes, dans cet ordre, parce que les navigateurs l'imposent :
 * 1. Copier le texte. Il n'est pas joint à la vidéo : sur iPhone, un texte ajouté fait disparaître
 *    plusieurs applications du menu (voir lib/share.ts).
 * 2. Envoyer la vidéo. Le menu ne s'ouvre que dans le geste de l'utilisateur, et la vidéo doit être
 *    déjà fabriquée : un export prend de 10 à 60 s, bien plus que ce que le navigateur accorde.
 *    D'où « Préparer la vidéo » (export, sans téléchargement), puis « Partager la vidéo ».
 *
 * Sans partage de fichiers (Firefox sur ordinateur, page en http, navigateur intégré à une
 * application, anciens iPhone) : téléchargement classique, avec la raison et où trouver le fichier.
 * Aucune issue n'est présentée comme une publication : on ne sait jamais si elle a eu lieu.
 */
import { useEffect, useId, useRef, useState } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconDownload, IconShare } from "@/components/ui/icons";
import ProgressBar from "@/components/ui/ProgressBar";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import { copyText } from "@/lib/clipboard";
import { PLATFORMS, publishBlock, type Platform, type PublishTexts } from "@/lib/ai/publish";
import { browserShareEnv, clipFile, shareClip, shareSupport, type ShareOutcome, type ShareSupport } from "@/lib/share";
import type { ExportState } from "@/state/project";

type DoneExport = Extract<ExportState, { status: "done" }>;
type ShareEnv = ReturnType<typeof browserShareEnv>;

/**
 * Partage d'une vidéo exportée. `support` vaut null au premier rendu (page statique : le
 * navigateur n'est connu qu'après), puis dit si le partage de vidéos est possible ici.
 */
export function useClipShare() {
  const [env, setEnv] = useState<ShareEnv | null>(null);
  useEffect(() => {
    setEnv(browserShareEnv());
  }, []);
  const support: ShareSupport | null = env ? shareSupport(env) : null;
  const [outcome, setOutcome] = useState<ShareOutcome | null>(null);

  /** À appeler directement dans le clic : rien n'est attendu avant l'ouverture du menu. */
  const share = (ex: DoneExport) => {
    if (!env?.nav) return;
    const file = clipFile(ex.blob, ex.fileName);
    // Vérification avec le vrai fichier (taille, type) : refusé → téléchargement proposé.
    if (!shareSupport(env, file).ok) {
      setOutcome("unsupported");
      return;
    }
    setOutcome(null);
    void shareClip(env.nav, file).then(setOutcome);
  };

  return { env, support, outcome, share, resetOutcome: () => setOutcome(null) };
}

/** Bouton « Partager la vidéo » et son issue, pour une vidéo déjà exportée (studio). Rien si le partage est impossible. */
export function ShareVideoButton({ ex, className = "" }: { ex: DoneExport; className?: string }) {
  const { env, support, outcome, share } = useClipShare();
  if (!support?.ok) return null;
  return (
    <div className={className}>
      <button type="button" onClick={() => share(ex)} className={button("primary", "md", "w-full")}>
        <IconShare />
        {t.share.shareVideo}
      </button>
      <ShareOutcomeLine outcome={outcome} ios={env?.device === "ios"} />
    </div>
  );
}

function ShareOutcomeLine({ outcome, ios }: { outcome: ShareOutcome | null; ios: boolean }) {
  const good = outcome === "shared" || outcome === "cancelled";
  return (
    <p className={`mt-1.5 text-[11px] leading-snug ${outcome && !good ? "text-danger" : "text-subtle"}`} aria-live="polite">
      {outcome ? t.share.outcome[outcome] : ios ? t.share.tipIos : null}
    </p>
  );
}

export default function SharePanel({
  ex,
  texts,
  title,
  waiting,
  exportDisabled,
  onPrepare,
  onCancel,
}: {
  ex: ExportState | undefined;
  /** Textes de publication de l'analyse (par réseau) ; sinon le titre du clip. */
  texts: PublishTexts | null;
  title: string;
  /** Dans la file d'export, pas encore commencé. */
  waiting: boolean;
  /** Un autre clip est en cours d'export. */
  exportDisabled: boolean;
  /** Exporter le clip sans le télécharger (connexion d'abord si besoin). */
  onPrepare: () => void;
  onCancel: () => void;
}) {
  const { env, support, outcome, share, resetOutcome } = useClipShare();
  const id = useId();

  // ---------- 1. Texte de publication ----------
  const [platform, setPlatform] = useState<Platform>("tiktok");
  const text = texts ? publishBlock(texts[platform]) : title.trim();
  const [copied, setCopied] = useState(false);
  const [copyFailed, setCopyFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = async () => {
    const ok = await copyText(text);
    setCopied(ok);
    setCopyFailed(!ok);
    if (timer.current) clearTimeout(timer.current);
    if (ok) timer.current = setTimeout(() => setCopied(false), 1800);
  };

  // ---------- 2. Vidéo ----------
  const running = ex?.status === "running";
  const done = ex?.status === "done" ? ex : null;
  // Vidéo préparée depuis ce panneau : « prête » est annoncé, et le focus va sur « Partager ».
  const [asked, setAsked] = useState(false);
  const shareButton = useRef<HTMLButtonElement>(null);
  const downloadLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!asked || !done) return;
    (support?.ok ? shareButton.current : downloadLink.current)?.focus({ preventScroll: true });
  }, [asked, done, support?.ok]);

  const ios = env?.device === "ios";
  const where = env?.device === "ios" ? t.share.whereIos : env?.device === "android" ? t.share.whereAndroid : null;
  const unsupported = support && !support.ok ? t.share.unsupported[support.reason] : null;

  return (
    <div className="flex flex-col gap-3">
      {text && (
        <section className="flex flex-col gap-2" aria-labelledby={`${id}-text`}>
          <h3 id={`${id}-text`} className="text-[11px] font-semibold uppercase tracking-wide text-subtle">
            {t.share.stepText}
          </h3>
          {texts && (
            <Segmented
              label={t.publish.platform}
              options={PLATFORMS.map((p) => ({ value: p, label: t.publish.platforms[p] }))}
              value={platform}
              onChange={(p) => {
                setPlatform(p);
                setCopied(false);
              }}
            />
          )}
          <p className="line-clamp-4 select-text whitespace-pre-wrap break-words rounded-xl border border-line bg-raised/30 px-2.5 py-2 text-[13px] leading-snug text-fg">
            {text}
          </p>
          <button type="button" onClick={copy} className={button("secondary", "sm", "w-full")}>
            {copied && <IconCheck className="h-3.5 w-3.5 text-success" />}
            {copied ? t.share.textCopied : t.share.copyText}
          </button>
          <p className="text-[11px] leading-snug text-subtle" aria-live="polite">
            {copyFailed ? <span className="text-danger">{t.publish.copyFailed}</span> : t.share.textHint}
          </p>
        </section>
      )}

      <section className="flex flex-col gap-2" aria-labelledby={`${id}-video`}>
        <h3 id={`${id}-video`} className="text-[11px] font-semibold uppercase tracking-wide text-subtle">
          {text ? t.share.stepVideo : t.share.videoOnly}
        </h3>

        {(unsupported || env?.inApp) && (
          <p className="flex items-start gap-1.5 text-[12px] leading-snug text-warning">
            <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
            <span>{env?.inApp ? t.share.inApp : unsupported}</span>
          </p>
        )}

        {running ? (
          <div aria-live="polite">
            <p className="text-[12px] text-muted">{t.share.preparing}</p>
            <div className="mt-1.5 flex items-center gap-2">
              <ProgressBar className="flex-1" value={ex.progress} />
              <span className="text-[11px] tabular-nums text-muted">{Math.round(ex.progress * 100)} %</span>
            </div>
            <p className="mt-1 text-[11px] text-subtle">{t.clips.keepTabOpen}</p>
            <button type="button" onClick={onCancel} className={button("secondary", "sm", "mt-2 w-full")}>
              {t.results.cancelExport}
            </button>
          </div>
        ) : waiting ? (
          <p className="text-[12px] text-muted">{t.results.waiting}</p>
        ) : done ? (
          <>
            {asked && !outcome && support?.ok && (
              <p className="flex items-center gap-1.5 text-[12px] text-success">
                <IconCheck className="h-3.5 w-3.5" />
                {t.share.ready}
              </p>
            )}
            {support?.ok && (
              <div>
                <button ref={shareButton} type="button" onClick={() => share(done)} className={button("primary", "md", "w-full")}>
                  <IconShare />
                  {t.share.shareVideo}
                </button>
                <ShareOutcomeLine outcome={outcome} ios={ios} />
              </div>
            )}
            <a
              ref={downloadLink}
              href={done.url}
              download={done.fileName}
              onClick={resetOutcome}
              className={support?.ok ? button("ghost", "sm", "w-full") : button("primary", "md", "w-full")}
            >
              <IconDownload className="h-4 w-4" />
              {t.share.download}
            </a>
            <p className="text-[11px] leading-snug text-subtle">{support?.ok ? t.share.tipMissing : where}</p>
          </>
        ) : (
          <>
            {ex?.status === "error" && (
              <p role="alert" className="flex items-start gap-1.5 text-[12px] text-danger">
                <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {ex.message}
              </p>
            )}
            <p className="text-[12px] leading-snug text-muted">{t.share.prepareHint}</p>
            <button
              type="button"
              onClick={() => {
                setAsked(true);
                onPrepare();
              }}
              disabled={exportDisabled}
              className={button("primary", "md", "w-full")}
            >
              {t.share.prepare}
            </button>
            {exportDisabled && <p className="text-[11px] text-muted">{t.studio.otherExporting}</p>}
          </>
        )}
      </section>

      <p className="border-t border-line pt-2 text-[11px] leading-snug text-subtle">{t.share.privacy}</p>
    </div>
  );
}
