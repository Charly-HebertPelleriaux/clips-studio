"use client";

import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { button, iconButton } from "@/components/ui/button";
import { IconAlert, IconClose, IconSpinner } from "@/components/ui/icons";
import { t, uiLocale } from "@/i18n";
import { preloadGoogle } from "@/lib/google-identity";
import { fetchMyVideos, YouTubeApiError, type ChannelVideo } from "@/lib/youtube-account";
import { formatTime } from "@/lib/time";
import { useAuth } from "@/state/auth";
import { usePreferences } from "@/state/preferences";
import { useYouTube } from "@/state/youtube";

type VideoList =
  | { kind: "idle" }
  | { kind: "loading"; videos: ChannelVideo[] }
  | { kind: "ready"; videos: ChannelVideo[]; next: string | null }
  | { kind: "error"; videos: ChannelVideo[]; next: string | null; message: string };

/**
 * Fenêtre « Ma chaîne YouTube » : connexion de la chaîne (Google), puis liste de ses vidéos.
 * « Ajouter » place la vidéo dans la barre d'import (page d'accueil), déjà reconnue comme étant
 * de la chaîne ; son analyse par les sous-titres arrive à l'étape 6.4.
 */
export default function YouTubeDialog({ leaving = false, onClose }: { leaving?: boolean; onClose: () => void }) {
  const tx = t.youtube;
  const { theme } = usePreferences();
  const { status: authStatus, requireAccount } = useAuth();
  const yt = useYouTube();
  const router = useRouter();
  const pathname = usePathname();
  const pick = (video: ChannelVideo) => {
    yt.queueVideo(video);
    onClose();
    if (pathname !== "/") router.push("/");
  };
  const [list, setList] = useState<VideoList>({ kind: "idle" });
  const panel = useRef<HTMLDivElement>(null);
  const loadCtrl = useRef<AbortController | null>(null);

  useEffect(() => {
    panel.current?.focus();
    preloadGoogle();
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => {
      window.removeEventListener("keydown", onKey);
      loadCtrl.current?.abort();
    };
  }, [onClose]);

  const { channel, getToken, markExpired, describeError } = yt;
  const load = useCallback(
    async (pageToken: string | null, previous: ChannelVideo[]) => {
      const token = getToken();
      if (!channel || !token) {
        markExpired();
        return;
      }
      loadCtrl.current?.abort();
      const ctrl = new AbortController();
      loadCtrl.current = ctrl;
      setList({ kind: "loading", videos: previous });
      try {
        const page = await fetchMyVideos(token, channel, pageToken, ctrl.signal);
        setList({ kind: "ready", videos: [...previous, ...page.videos], next: page.nextPageToken });
      } catch (e) {
        if (ctrl.signal.aborted) return;
        console.error(e);
        if (e instanceof YouTubeApiError && e.kind === "unauthorized") markExpired();
        setList({ kind: "error", videos: previous, next: pageToken, message: describeError(e) });
      }
    },
    [channel, getToken, markExpired, describeError],
  );

  // Première page dès que la chaîne est connectée.
  const connected = yt.status === "connected";
  useEffect(() => {
    if (connected) void load(null, []);
    else setList({ kind: "idle" });
  }, [connected, load]);

  const signedIn = authStatus === "signed-in";

  return (
    <div data-theme={theme} className={`fixed inset-0 z-50 grid place-items-center p-4 ${leaving ? "pointer-events-none" : ""}`}>
      <button
        type="button"
        aria-label={t.common.close}
        onClick={onClose}
        className={`absolute inset-0 bg-black/60 backdrop-blur-[2px] ${leaving ? "animate-fade-out" : "animate-fade-in"}`}
      />
      <div
        ref={panel}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-labelledby="youtube-title"
        className={`relative flex max-h-[min(640px,calc(100dvh-2rem))] w-full max-w-lg flex-col rounded-2xl border border-line bg-surface text-fg shadow-[var(--shadow-pop)] outline-none ${leaving ? "animate-pop-out" : "animate-pop-in"}`}
      >
        <button type="button" aria-label={t.common.close} onClick={onClose} className={iconButton("sm", "absolute right-3 top-3")}>
          <IconClose className="h-3.5 w-3.5" />
        </button>

        <div className="p-5 pb-4">
          <h2 id="youtube-title" className="pr-8 font-display text-lg font-bold tracking-tight">
            {tx.title}
          </h2>

          {!yt.available ? (
            <p className="mt-1 text-[13px] leading-relaxed text-muted">{tx.notConfigured}</p>
          ) : !signedIn ? (
            <>
              <p className="mt-1 text-[13px] leading-relaxed text-muted">{tx.needAccount}</p>
              <button type="button" onClick={() => requireAccount(tx.needAccount)} className={button("inverse", "sm", "mt-4")}>
                {t.common.signIn}
              </button>
            </>
          ) : yt.channel ? (
            <ChannelHeader />
          ) : (
            <ConnectIntro />
          )}

          {yt.error && (
            <p role="alert" className="mt-3 flex items-start gap-1.5 text-xs leading-relaxed text-danger">
              <IconAlert className="mt-px h-3.5 w-3.5 shrink-0" />
              {yt.error}
            </p>
          )}
        </div>

        {signedIn && connected && (
          <div className="min-h-0 flex-1 overflow-y-auto border-t border-line px-2 py-2">
            <VideoRows list={list} onPick={pick} onMore={(next) => list.kind !== "idle" && void load(next, list.videos)} />
          </div>
        )}
      </div>
    </div>
  );
}

function ConnectIntro() {
  const tx = t.youtube;
  const { status, connect } = useYouTube();
  return (
    <>
      <p className="mt-1 text-[13px] leading-relaxed text-muted">{tx.intro}</p>
      <ul className="mt-3 space-y-1 text-[13px] leading-relaxed text-muted">
        {tx.introPoints.map((p) => (
          <li key={p} className="flex gap-2">
            <span aria-hidden="true" className="text-accent">
              •
            </span>
            {p}
          </li>
        ))}
      </ul>
      <button
        type="button"
        onMouseEnter={preloadGoogle}
        onClick={() => void connect()}
        disabled={status === "connecting"}
        className={button("primary", "md", "mt-4")}
      >
        {status === "connecting" && <IconSpinner />}
        {status === "connecting" ? tx.connecting : tx.connectWithGoogle}
      </button>
    </>
  );
}

function ChannelHeader() {
  const tx = t.youtube;
  const { channel, status, connect, disconnect } = useYouTube();
  const [confirm, setConfirm] = useState(false);
  if (!channel) return null;
  return (
    <div className="mt-3">
      <div className="flex items-center gap-3 rounded-xl border border-line bg-raised/40 p-3">
        {channel.thumbnail ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={channel.thumbnail} alt="" referrerPolicy="no-referrer" className="h-10 w-10 shrink-0 rounded-full bg-raised object-cover" />
        ) : (
          <span aria-hidden="true" className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-raised font-semibold text-muted">
            {channel.title.slice(0, 1).toUpperCase()}
          </span>
        )}
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-semibold" title={channel.title}>
            {channel.title}
          </p>
          <p className="text-xs text-subtle">{status === "connected" ? tx.connected : tx.expiredShort}</p>
        </div>
        {status !== "connected" && (
          <button
            type="button"
            onMouseEnter={preloadGoogle}
            onClick={() => void connect()}
            disabled={status === "connecting"}
            className={button("primary", "sm")}
          >
            {status === "connecting" && <IconSpinner />}
            {tx.reconnect}
          </button>
        )}
      </div>
      {status !== "connected" && <p className="mt-2 text-xs leading-relaxed text-subtle">{tx.expiredHint}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        {confirm ? (
          <>
            <span className="text-xs text-muted">{tx.disconnectConfirm}</span>
            <button type="button" onClick={() => setConfirm(false)} className={button("ghost", "sm")}>
              {t.common.cancel}
            </button>
            <button type="button" onClick={() => void disconnect()} className={button("secondary", "sm", "text-danger")}>
              {tx.disconnect}
            </button>
          </>
        ) : (
          <button type="button" onClick={() => setConfirm(true)} className={button("ghost", "sm", "-ml-3")}>
            {tx.disconnect}
          </button>
        )}
      </div>
    </div>
  );
}

function VideoRows({
  list,
  onPick,
  onMore,
}: {
  list: VideoList;
  onPick: (video: ChannelVideo) => void;
  onMore: (next: string | null) => void;
}) {
  const tx = t.youtube;
  if (list.kind === "idle") return null;
  const { videos } = list;
  const date = (iso: string) => {
    const d = new Date(iso);
    return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString(uiLocale(), { day: "numeric", month: "short", year: "numeric" });
  };

  return (
    <div aria-live="polite" aria-busy={list.kind === "loading"}>
      {videos.length === 0 && list.kind === "ready" && <p className="px-3 py-6 text-center text-[13px] text-muted">{tx.noVideos}</p>}
      {videos.length > 0 && (
        <ul aria-label={tx.videosLabel}>
          {videos.map((v) => (
            <li key={v.id} className="flex items-center gap-3 rounded-xl px-2 py-2 hover:bg-raised/50">
              {/* eslint-disable-next-line @next/next/no-img-element */}
              <img src={v.thumbnail || `https://i.ytimg.com/vi/${v.id}/mqdefault.jpg`} alt="" loading="lazy" className="h-12 w-[5.33rem] shrink-0 rounded-lg bg-raised object-cover" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium" title={v.title}>
                  {v.title}
                </p>
                <p className="mt-0.5 flex flex-wrap items-center gap-x-2 text-xs text-subtle">
                  {v.duration > 0 && <span>{formatTime(v.duration, false)}</span>}
                  <span className={v.privacy === "public" ? "" : "text-warning"}>{tx.privacy[v.privacy]}</span>
                  {date(v.publishedAt) && <span>{date(v.publishedAt)}</span>}
                </p>
              </div>
              <button type="button" onClick={() => onPick(v)} aria-label={tx.analyzeLabel(v.title)} className={button("secondary", "sm")}>
                {tx.analyze}
              </button>
            </li>
          ))}
        </ul>
      )}
      {list.kind === "loading" && (
        <p className="flex items-center justify-center gap-2 px-3 py-4 text-[13px] text-muted">
          <IconSpinner /> {tx.loadingVideos}
        </p>
      )}
      {list.kind === "error" && (
        <div className="px-3 py-3 text-center">
          <p role="alert" className="text-[13px] text-danger">
            {list.message}
          </p>
          <button type="button" onClick={() => onMore(list.next)} className={button("ghost", "sm", "mt-1")}>
            {tx.retry}
          </button>
        </div>
      )}
      {list.kind === "ready" && list.next && (
        <div className="px-3 py-2 text-center">
          <button type="button" onClick={() => onMore(list.next)} className={button("ghost", "sm")}>
            {tx.more}
          </button>
        </div>
      )}
      <p className="px-3 pb-2 pt-1 text-center text-[11.5px] text-subtle">{tx.analyzeHint}</p>
    </div>
  );
}
