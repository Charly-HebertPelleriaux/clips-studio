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
import { useEffect, useId, useRef, useState, type ReactNode } from "react";
import { button } from "@/components/ui/button";
import { IconAlert, IconCheck, IconDownload, IconShare } from "@/components/ui/icons";
import ProgressBar from "@/components/ui/ProgressBar";
import Segmented from "@/components/ui/Segmented";
import { t } from "@/i18n";
import { copyText } from "@/lib/clipboard";
import { fallbackPublish, PLATFORMS, publishBlock, publishHashtags, type Platform, type PublishTexts } from "@/lib/ai/publish";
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
      <ShareOutcomeLine outcome={outcome} />
    </div>
  );
}

/** Issue du partage, seulement en cas d'échec (le reste se voit). */
function ShareOutcomeLine({ outcome }: { outcome: ShareOutcome | null }) {
  const failed = outcome && outcome !== "shared" && outcome !== "cancelled";
  return (
    <p className="mt-1.5 text-[11px] leading-snug text-danger empty:hidden" aria-live="polite">
      {failed && t.share.outcome[outcome]}
    </p>
  );
}

/**
 * Page d'envoi de chaque réseau, pour l'ordinateur : son menu de partage ne propose pas ces
 * applications, et un site ne peut pas leur remettre un fichier (il faut leurs API, comptes reliés).
 */
const UPLOAD_PAGE: Record<Platform, string> = {
  tiktok: "https://www.tiktok.com/tiktokstudio/upload",
  reels: "https://www.instagram.com/",
  shorts: "https://www.youtube.com/upload",
};

type CopyField = "title" | "hashtags" | "all";

/** Un champ du brouillon de publication : libellé, bouton Copier, contenu. */
function DraftField({
  label,
  copied,
  disabled,
  onCopy,
  children,
}: {
  label: string;
  copied: boolean;
  disabled: boolean;
  onCopy: () => void;
  children: ReactNode;
}) {
  return (
    <div className="px-3 py-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] font-medium text-subtle">{label}</span>
        <button
          type="button"
          onClick={onCopy}
          disabled={disabled}
          aria-label={t.publish.copyField(label)}
          className="-my-1 -mr-1.5 inline-flex h-7 shrink-0 items-center gap-1 rounded-full px-2.5 text-[11px] font-semibold text-muted transition-colors hover:bg-raised hover:text-fg disabled:pointer-events-none disabled:opacity-40"
        >
          {copied && <IconCheck className="h-3 w-3 text-success" />}
          {copied ? t.publish.copied : t.publish.copy}
        </button>
      </div>
      <div className="mt-1 select-text break-words text-[13px] leading-snug text-fg">{children}</div>
    </div>
  );
}

export default function SharePanel({
  ex,
  texts,
  fallback,
  waiting,
  exportDisabled,
  onPrepare,
  onCancel,
  downloaded = false,
}: {
  /** Studio : la vidéo est déjà téléchargée à l'export, on propose le réseau, puis un nouvel export. */
  downloaded?: boolean;
  ex: ExportState | undefined;
  /** Textes de publication de l'analyse (par réseau), ou null pour une analyse plus ancienne. */
  texts: PublishTexts | null;
  /** Analyse plus ancienne : accroche du clip (titre). */
  fallback: { title: string };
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
  // Le réseau choisi sert aussi à l'étape 2 (application à choisir, page d'envoi).
  const [platform, setPlatform] = useState<Platform>("tiktok");
  const post = (texts ?? fallbackPublish(fallback.title))[platform];
  const values: Record<CopyField, string> = {
    title: post.title,
    hashtags: publishHashtags(post),
    all: publishBlock(post),
  };
  const [copied, setCopied] = useState<CopyField | null>(null);
  const [copyFailed, setCopyFailed] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );
  const copy = async (field: CopyField) => {
    if (!values[field]) return;
    const ok = await copyText(values[field]);
    setCopied(ok ? field : null);
    setCopyFailed(!ok);
    if (timer.current) clearTimeout(timer.current);
    if (ok) timer.current = setTimeout(() => setCopied(null), 1800);
  };

  // ---------- 2. Vidéo ----------
  const running = ex?.status === "running";
  const done = ex?.status === "done" ? ex : null;
  // Ordinateur : le menu de partage du système ne propose ni TikTok, ni Instagram, ni YouTube.
  const desktop = env?.device === "other";
  const shareFirst = Boolean(support?.ok) && !desktop;
  // Vidéo préparée depuis ce panneau : « prête » est annoncé, et le focus va sur « Partager ».
  const [asked, setAsked] = useState(false);
  const shareButton = useRef<HTMLButtonElement>(null);
  const downloadLink = useRef<HTMLAnchorElement>(null);
  const uploadLink = useRef<HTMLAnchorElement>(null);
  useEffect(() => {
    if (!asked || !done) return;
    (shareFirst ? shareButton.current : desktop ? uploadLink.current : downloadLink.current)?.focus({ preventScroll: true });
  }, [asked, done, shareFirst, desktop]);

  const app = t.share.apps[platform];
  const unsupported = support && !support.ok ? t.share.unsupported[support.reason] : null;
  const stepTitle = "text-[13px] font-semibold text-fg";

  return (
    <div className="flex flex-col gap-4">
      <section className="flex flex-col gap-2" aria-labelledby={`${id}-text`}>
        <h3 id={`${id}-text`} className={stepTitle}>
          {t.share.stepText}
        </h3>
        <Segmented
          label={t.publish.platform}
          options={PLATFORMS.map((p) => ({ value: p, label: t.publish.platforms[p] }))}
          value={platform}
          onChange={(p) => {
            setPlatform(p);
            setCopied(null);
          }}
        />
        {/* Brouillon tel qu'il apparaîtra : titre, puis hashtags. */}
        <div className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-raised/30">
          <DraftField
            label={t.publish.fields.title}
            copied={copied === "title"}
            disabled={!values.title}
            onCopy={() => copy("title")}
          >
            <p className="font-semibold">{post.title || <span className="font-normal text-subtle">{t.publish.none}</span>}</p>
          </DraftField>
          <DraftField
            label={t.publish.fields.hashtags}
            copied={copied === "hashtags"}
            disabled={!values.hashtags}
            onCopy={() => copy("hashtags")}
          >
            {values.hashtags ? (
              <p className="font-medium text-accent">{values.hashtags}</p>
            ) : (
              <p className="text-subtle">{t.publish.none}</p>
            )}
          </DraftField>
        </div>
        <button type="button" onClick={() => copy("all")} disabled={!values.all} className={button("secondary", "sm", "w-full")}>
          {copied === "all" && <IconCheck className="h-3.5 w-3.5 text-success" />}
          {copied === "all" ? t.publish.copiedAll : t.publish.copyAll}
        </button>
        <p className="text-[11px] leading-snug text-danger empty:hidden" aria-live="polite">
          {copyFailed && t.publish.copyFailed}
        </p>
      </section>

      <section className="flex flex-col gap-2" aria-labelledby={`${id}-video`}>
        <h3 id={`${id}-video`} className={stepTitle}>
          {t.share.stepVideo(app)}
        </h3>

        {((unsupported && !desktop) || env?.inApp) && (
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
            <button type="button" onClick={onCancel} className={button("secondary", "sm", "mt-2 w-full")}>
              {t.results.cancelExport}
            </button>
          </div>
        ) : waiting ? (
          <p className="text-[12px] text-muted">{t.results.waiting}</p>
        ) : done && downloaded ? (
          <>
            {shareFirst ? (
              <div>
                <button type="button" onClick={() => share(done)} className={button("primary", "md", "w-full")}>
                  <IconShare />
                  {t.share.shareVideo}
                </button>
                <ShareOutcomeLine outcome={outcome} />
              </div>
            ) : (
              <>
                <a
                  href={UPLOAD_PAGE[platform]}
                  target="_blank"
                  rel="noopener noreferrer"
                  onClick={() => void copy("all")}
                  className={button("primary", "md", "w-full")}
                >
                  {t.share.openApp(app)}
                </a>
                {support?.ok && (
                  <div>
                    <button type="button" onClick={() => share(done)} className={button("ghost", "sm", "w-full")}>
                      <IconShare className="h-4 w-4" />
                      {t.share.shareOther}
                    </button>
                    <ShareOutcomeLine outcome={outcome} />
                  </div>
                )}
              </>
            )}
            <button type="button" onClick={onPrepare} disabled={exportDisabled} className={button("ghost", "sm", "w-full")}>
              <IconDownload className="h-4 w-4" />
              {t.share.exportAgain}
            </button>
          </>
        ) : done ? (
          <>
            {shareFirst && (
              <div>
                <button ref={shareButton} type="button" onClick={() => share(done)} className={button("primary", "md", "w-full")}>
                  <IconShare />
                  {t.share.shareVideo}
                </button>
                <ShareOutcomeLine outcome={outcome} />
              </div>
            )}
            {desktop && (
              // Un clic : vidéo téléchargée et texte copié, puis la page d'envoi s'ouvre (il reste à y glisser le fichier).
              <a
                ref={uploadLink}
                href={UPLOAD_PAGE[platform]}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  downloadLink.current?.click();
                  void copy("all");
                }}
                className={button("primary", "md", "w-full")}
              >
                {t.share.openApp(app)}
              </a>
            )}
            {/* Sur ordinateur, lien caché : « Ouvrir {app} » le déclenche. */}
            <a
              ref={downloadLink}
              href={done.url}
              download={done.fileName}
              onClick={resetOutcome}
              hidden={desktop}
              className={shareFirst ? button("ghost", "sm", "w-full") : button("primary", "md", "w-full")}
            >
              <IconDownload className="h-4 w-4" />
              {t.share.download}
            </a>
            {desktop && support?.ok && (
              <div>
                <button type="button" onClick={() => share(done)} className={button("ghost", "sm", "w-full")}>
                  <IconShare className="h-4 w-4" />
                  {t.share.shareOther}
                </button>
                <ShareOutcomeLine outcome={outcome} />
              </div>
            )}
          </>
        ) : (
          <>
            {ex?.status === "error" && (
              <p role="alert" className="flex items-start gap-1.5 text-[12px] text-danger">
                <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                {ex.message}
              </p>
            )}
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

    </div>
  );
}
