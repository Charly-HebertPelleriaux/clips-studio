"use client";

/**
 * Chaîne YouTube connectée (étape 6.2).
 *
 * - L'accès donné par Google (environ 1 h) reste en mémoire : jamais enregistré.
 * - Seuls le nom et l'image de la chaîne sont gardés dans ce navigateur, pour l'affichage
 *   (« Chaîne connectée : … — Reconnecter » après expiration ou rechargement de la page).
 * - Réservé aux comptes Clips Studio connectés ; à la déconnexion du compte, la chaîne est oubliée.
 *
 * `openYouTube()` ouvre la fenêtre « Ma chaîne YouTube » (connexion puis liste des vidéos).
 */
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import YouTubeDialog from "@/components/youtube/YouTubeDialog";
import { GoogleAuthError, requestGoogleAccess, revokeGoogleAccess, type GoogleAccess } from "@/lib/google-identity";
import {
  fetchMyChannel,
  fetchOwnership,
  YouTubeApiError,
  youtubeConnectConfigured,
  type ChannelVideo,
  type YouTubeChannel,
} from "@/lib/youtube-account";
import { youtubeErrorMessage } from "@/lib/youtube-errors";
import { useAuth } from "./auth";
import { usePresence } from "./usePresence";

const STORAGE_KEY = "clips-studio:youtube-channel";

export type YouTubeStatus =
  /** Aucune chaîne connectée. */
  | "disconnected"
  /** Fenêtre de Google ouverte. */
  | "connecting"
  /** Chaîne connue, mais accès expiré (ou page rechargée) : un clic pour reprendre. */
  | "expired"
  | "connected";

/** Un lien collé est-il une vidéo de la chaîne connectée ? (étape 6.3) */
export type Ownership =
  /** Aucune chaîne connectée (ou fonction non configurée) : parcours habituel. */
  | { kind: "none" }
  /** Chaîne connue mais accès expiré : « Reprendre l'accès » pour vérifier. */
  | { kind: "expired" }
  | { kind: "own"; video: ChannelVideo }
  | { kind: "other" }
  /** Vérification impossible (quota, réseau…) : parcours habituel, avec le message. */
  | { kind: "error"; message: string };

interface YouTubeContextValue {
  /** La fonction est-elle proposée (identifiant Google configuré) ? */
  available: boolean;
  status: YouTubeStatus;
  channel: YouTubeChannel | null;
  /** Dernière erreur à afficher (texte prêt), ou null. */
  error: string | null;
  /** Connexion (ou reconnexion après expiration). À appeler depuis un clic. */
  connect: () => Promise<boolean>;
  /** Oublie la chaîne et retire l'autorisation chez Google. */
  disconnect: () => Promise<void>;
  /** Accès encore valable, ou null (il faut alors appeler connect depuis un clic). */
  getToken: () => string | null;
  /** À appeler quand l'API répond « accès expiré » : passe en « expired ». */
  markExpired: () => void;
  /** Texte d'erreur pour une erreur de l'API YouTube ou de Google. */
  describeError: (e: unknown) => string;
  openYouTube: () => void;
  /** Vérifie si la vidéo d'un lien vient de la chaîne connectée (1 unité de quota). */
  checkOwnership: (videoId: string, signal?: AbortSignal) => Promise<Ownership>;
  /** Vidéos choisies dans « Ma chaîne YouTube » › Analyser, en attente dans la barre d'import. */
  queued: ChannelVideo[];
  queueVideo: (video: ChannelVideo) => void;
  clearQueued: () => void;
}

const YouTubeContext = createContext<YouTubeContextValue | null>(null);

function readChannel(): YouTubeChannel | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const c = JSON.parse(raw) as Partial<YouTubeChannel>;
    return typeof c.id === "string" && typeof c.uploadsPlaylistId === "string"
      ? { id: c.id, title: String(c.title ?? c.id), thumbnail: String(c.thumbnail ?? ""), uploadsPlaylistId: c.uploadsPlaylistId }
      : null;
  } catch {
    return null;
  }
}

function writeChannel(channel: YouTubeChannel | null) {
  try {
    if (channel) localStorage.setItem(STORAGE_KEY, JSON.stringify(channel));
    else localStorage.removeItem(STORAGE_KEY);
  } catch {
    /* stockage indisponible (navigation privée) : la chaîne sera simplement redemandée */
  }
}

export function YouTubeProvider({ children }: { children: ReactNode }) {
  const { status: authStatus } = useAuth();
  const [channel, setChannel] = useState<YouTubeChannel | null>(null);
  const [status, setStatus] = useState<YouTubeStatus>("disconnected");
  const [error, setError] = useState<string | null>(null);
  const [dialogOpen, setDialogOpen] = useState(false);
  const dialog = usePresence(dialogOpen);
  const access = useRef<GoogleAccess | null>(null);

  // Chaîne gardée dans ce navigateur : affichée, mais l'accès est à reprendre (« expired »).
  useEffect(() => {
    const saved = readChannel();
    if (saved) {
      setChannel(saved);
      setStatus("expired");
    }
  }, []);

  const forget = useCallback(() => {
    access.current = null;
    writeChannel(null);
    setChannel(null);
    setStatus("disconnected");
    setError(null);
  }, []);

  // Déconnexion du compte Clips Studio : la chaîne est oubliée aussi (pas pendant le chargement).
  useEffect(() => {
    if (authStatus === "signed-out" && readChannel()) {
      const token = access.current?.token;
      forget();
      if (token) void revokeGoogleAccess(token);
    }
  }, [authStatus, forget]);

  const getToken = useCallback(() => {
    const a = access.current;
    if (a && a.expiresAt > Date.now()) return a.token;
    return null;
  }, []);

  const markExpired = useCallback(() => {
    access.current = null;
    setStatus((s) => (s === "connected" ? "expired" : s));
  }, []);

  const connect = useCallback(async () => {
    if (!youtubeConnectConfigured) return false;
    const known = channel;
    setStatus("connecting");
    setError(null);
    try {
      // Chaîne déjà connue dans ce navigateur : reprise sans redemander l'autorisation.
      const granted = await requestGoogleAccess(known ? "refresh" : "consent");
      const found = await fetchMyChannel(granted.token);
      access.current = granted;
      writeChannel(found);
      setChannel(found);
      setStatus("connected");
      return true;
    } catch (e) {
      // Fenêtre fermée ou accès refusé : choix de l'utilisateur, pas une panne.
      if (e instanceof GoogleAuthError && (e.kind === "closed" || e.kind === "denied")) console.warn(e.message);
      else console.error(e);
      setError(youtubeErrorMessage(e));
      setStatus(known ? "expired" : "disconnected");
      return false;
    }
  }, [channel]);

  const disconnect = useCallback(async () => {
    const token = access.current?.token;
    forget();
    if (token) await revokeGoogleAccess(token);
  }, [forget]);

  const checkOwnership = useCallback(
    async (videoId: string, signal?: AbortSignal): Promise<Ownership> => {
      if (!youtubeConnectConfigured || !channel) return { kind: "none" };
      const token = getToken();
      if (!token) {
        markExpired();
        return { kind: "expired" };
      }
      try {
        return await fetchOwnership(token, channel.id, videoId, signal);
      } catch (e) {
        if (signal?.aborted) throw e;
        if (e instanceof YouTubeApiError && e.kind === "unauthorized") {
          markExpired();
          return { kind: "expired" };
        }
        console.error(e);
        return { kind: "error", message: youtubeErrorMessage(e) };
      }
    },
    [channel, getToken, markExpired],
  );

  const [queued, setQueued] = useState<ChannelVideo[]>([]);
  const queueVideo = useCallback((video: ChannelVideo) => {
    setQueued((list) => (list.some((v) => v.id === video.id) ? list : [...list, video]));
  }, []);
  const clearQueued = useCallback(() => setQueued([]), []);

  const openYouTube = useCallback(() => setDialogOpen(true), []);
  const closeDialog = useCallback(() => setDialogOpen(false), []);

  const value = useMemo(
    () => ({
      available: youtubeConnectConfigured,
      status,
      channel,
      error,
      connect,
      disconnect,
      getToken,
      markExpired,
      describeError: youtubeErrorMessage,
      openYouTube,
      checkOwnership,
      queued,
      queueVideo,
      clearQueued,
    }),
    [status, channel, error, connect, disconnect, getToken, markExpired, openYouTube, checkOwnership, queued, queueVideo, clearQueued],
  );

  return (
    <YouTubeContext.Provider value={value}>
      {children}
      {dialog.mounted && <YouTubeDialog leaving={dialog.leaving} onClose={closeDialog} />}
    </YouTubeContext.Provider>
  );
}

export function useYouTube(): YouTubeContextValue {
  const ctx = useContext(YouTubeContext);
  if (!ctx) throw new Error("useYouTube doit être utilisé dans <YouTubeProvider>.");
  return ctx;
}
