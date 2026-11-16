/**
 * Partage d'un clip exporté vers une autre application (TikTok, Instagram, YouTube, messageries…)
 * par le menu de partage du téléphone (API Web Share, niveau 2 : partage de fichiers).
 *
 * Rien ne passe par Clips Studio : la vidéo, déjà fabriquée dans le navigateur, est remise
 * directement au système, qui la transmet à l'application choisie. Pas de serveur, pas de
 * connexion aux comptes sociaux. La publication elle-même se fait (ou non) dans cette application :
 * on ne peut jamais savoir si elle a eu lieu, et on ne le prétend jamais.
 *
 * Règles des navigateurs, dont dépend tout ce fichier :
 * - `navigator.share` n'existe que sur une page sécurisée (https, ou localhost) ;
 * - il doit être appelé PENDANT le geste de l'utilisateur (clic, toucher). Safari est le plus
 *   strict : la moindre attente avant l'appel (lecture d'un fichier, export…) le fait refuser.
 *   D'où : le fichier est préparé avant, et `shareClip` appelle `share` sans rien attendre ;
 * - `navigator.canShare({ files })` dit si ce fichier précis peut être partagé (type, taille).
 *
 * Le texte de publication n'est PAS joint au partage : sur iPhone, un texte ajouté au fichier
 * fait disparaître du menu plusieurs applications (dont « Enregistrer la vidéo »), et TikTok ou
 * Instagram l'ignorent de toute façon. Il se copie à part (lib/clipboard.ts), puis se colle.
 *
 * Fichier sans dépendance (testé par tests/share.test.ts avec un faux navigateur).
 */

/** Type du fichier exporté (lib/video/export-clip.ts). */
export const CLIP_MIME = "video/mp4";

/** Ce dont ce fichier a besoin de `navigator` (permet de le tester sans navigateur). */
export interface ShareNavigator {
  share?: (data: ShareData) => Promise<void>;
  canShare?: (data?: ShareData) => boolean;
}

/** Pourquoi le partage direct d'une vidéo est impossible ici. */
export type ShareUnsupported =
  /** Page non sécurisée (http) : l'API est masquée par le navigateur. */
  | "insecure"
  /** Pas d'API de partage (Firefox sur ordinateur, navigateur intégré à une application…). */
  | "no-api"
  /** Partage de liens ou de textes seulement, pas de fichiers (anciens iOS, Firefox Android…). */
  | "no-files";

export type ShareSupport = { ok: true } | { ok: false; reason: ShareUnsupported };

/**
 * Issue d'un partage. Aucune ne veut dire « publié » : au mieux, la vidéo a été remise à
 * l'application choisie, qui demande encore une validation.
 */
export type ShareOutcome =
  /** Le menu a été suivi d'un choix (Android : l'application est ouverte ; iPhone : l'action est faite). */
  | "shared"
  /** Menu fermé sans choix (ou abandonné dans l'application, sur iPhone). */
  | "cancelled"
  /** Le navigateur refuse (geste perdu, autorisation de la page, fichier refusé). */
  | "refused"
  /** Un menu de partage est déjà ouvert. */
  | "busy"
  /** Ce fichier ne peut pas être partagé ici (type ou taille). */
  | "unsupported"
  | "failed";

/** Le fichier à partager : nom de l'export, type vidéo explicite (exigé pour figurer dans le menu). */
export function clipFile(blob: Blob, fileName: string): File {
  return new File([blob], fileName, { type: CLIP_MIME, lastModified: Date.now() });
}

/**
 * Le navigateur sait-il remettre ce fichier (ou, sans fichier, une vidéo MP4) à une autre
 * application ? Sans fichier, la réponse sert à préparer l'interface ; avec le vrai fichier,
 * elle est définitive.
 */
export function shareSupport(env: { nav?: ShareNavigator | null; secure: boolean }, file?: File): ShareSupport {
  if (!env.secure) return { ok: false, reason: "insecure" };
  const nav = env.nav;
  if (!nav || typeof nav.share !== "function") return { ok: false, reason: "no-api" };
  if (typeof nav.canShare !== "function") return { ok: false, reason: "no-files" };
  const probe = file ?? new File([new Uint8Array(8)], "clip.mp4", { type: CLIP_MIME });
  try {
    return nav.canShare({ files: [probe] }) ? { ok: true } : { ok: false, reason: "no-files" };
  } catch {
    return { ok: false, reason: "no-files" };
  }
}

/** Traduit le refus du navigateur (DOMException) en issue compréhensible. */
export function shareOutcome(error: unknown): ShareOutcome {
  const name = (error as { name?: unknown } | null)?.name;
  switch (name) {
    case "AbortError":
      return "cancelled";
    case "NotAllowedError":
    case "SecurityError":
      return "refused";
    case "InvalidStateError":
      return "busy";
    case "TypeError":
    case "DataError":
    case "NotSupportedError":
      return "unsupported";
    default:
      return "failed";
  }
}

/**
 * Ouvre le menu de partage avec la vidéo seule. À appeler directement dans le gestionnaire du
 * clic, sans `await` avant : `navigator.share` est appelé immédiatement (exigence de Safari).
 * Ne lève jamais d'erreur : renvoie l'issue.
 */
export function shareClip(nav: ShareNavigator, file: File): Promise<ShareOutcome> {
  if (typeof nav.share !== "function") return Promise.resolve("unsupported");
  let pending: Promise<void>;
  try {
    pending = nav.share({ files: [file] });
  } catch (error) {
    return Promise.resolve(shareOutcome(error));
  }
  return Promise.resolve(pending).then(
    () => "shared" as const,
    (error: unknown) => shareOutcome(error),
  );
}

/** Appareil, pour adapter les conseils (où va un fichier téléchargé, quoi choisir dans le menu). */
export type Device = "ios" | "android" | "other";

/**
 * iPhone, iPad (qui se présente comme un Mac, mais tactile) ou Android.
 * `touchPoints` : `navigator.maxTouchPoints`.
 */
export function deviceOf(userAgent: string, touchPoints = 0): Device {
  if (/android/i.test(userAgent)) return "android";
  if (/iphone|ipad|ipod/i.test(userAgent)) return "ios";
  if (/macintosh/i.test(userAgent) && touchPoints > 1) return "ios";
  return "other";
}

/**
 * Navigateur intégré à une application (lien ouvert depuis Instagram, TikTok, Facebook,
 * Snapchat, LinkedIn…) : le partage et le téléchargement y sont souvent bloqués. On conseille
 * alors d'ouvrir la page dans Safari ou Chrome.
 */
export function isInAppBrowser(userAgent: string): boolean {
  return /\b(Instagram|FBAN|FBAV|FB_IAB|FBIOS|BytedanceWebview|musical_ly|TikTok|Snapchat|LinkedInApp|Line\/|Twitter|Pinterest)\b/i.test(
    userAgent,
  );
}

/** Contexte réel du navigateur (appelé seulement dans le navigateur, après le premier rendu). */
export function browserShareEnv(): { nav: ShareNavigator | null; secure: boolean; device: Device; inApp: boolean } {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return { nav: null, secure: false, device: "other", inApp: false };
  }
  const ua = navigator.userAgent || "";
  return {
    nav: navigator,
    secure: window.isSecureContext,
    device: deviceOf(ua, navigator.maxTouchPoints || 0),
    inApp: isInAppBrowser(ua),
  };
}
