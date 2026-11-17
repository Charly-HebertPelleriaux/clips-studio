/**
 * Profil de l'utilisateur : règles du pseudo et des textes, couleurs, statistiques et distinctions.
 *
 * Fonctions « pures » (ni réseau, ni navigateur) : testées dans tests/profile.test.ts.
 * Les MÊMES règles sont appliquées par la base (supabase/migrations/20261117200000_profil.sql) :
 * ici, elles servent seulement à prévenir l'utilisateur avant l'envoi. Les statistiques et les
 * distinctions, elles, sont calculées par la base (fonction mes_statistiques) : le site ne fait
 * que les lire et les mettre en forme.
 */

// ---------- Pseudo, nom affiché, biographie ----------

export const USERNAME_MIN = 3;
export const USERNAME_MAX = 24;
export const DISPLAY_NAME_MAX = 40;
export const BIO_MAX = 160;

/** Pseudos jamais attribués (même liste que pseudo_reserve dans la base). */
const RESERVED = new Set([
  "admin", "administrateur", "administrator", "root", "system", "systeme", "support", "aide", "help",
  "contact", "moderateur", "moderator", "staff", "equipe", "team", "officiel", "official",
  "clips", "clipsstudio", "clips.studio", "clips_studio", "clipia", "studio", "profil", "profile",
  "transparence", "parametres", "settings", "offres", "resultats", "connexion", "compte", "account",
  "null", "undefined", "anonyme", "anonymous", "invite", "guest",
]);

/** Pseudo tel qu'il sera enregistré : minuscules, sans espaces autour ni « @ » en tête. */
export function normalizeUsername(input: string): string {
  return input.trim().replace(/^@+/, "").toLowerCase();
}

export type UsernameIssue = "short" | "long" | "chars" | "edges" | "double" | "reserved";

/** Ce qui ne va pas dans un pseudo déjà normalisé (null : il est valide). */
export function usernameIssue(username: string): UsernameIssue | null {
  if (username.length < USERNAME_MIN) return "short";
  if (username.length > USERNAME_MAX) return "long";
  if (!/^[a-z0-9._]+$/.test(username)) return "chars";
  if (!/^[a-z0-9].*[a-z0-9]$/.test(username)) return "edges";
  if (/[._]{2}/.test(username)) return "double";
  if (RESERVED.has(username)) return "reserved";
  return null;
}

/** Texte libre nettoyé comme par la base : caractères de contrôle retirés, espaces regroupés. */
export function cleanProfileText(input: string): string {
  // eslint-disable-next-line no-control-regex
  return input.replace(/[\u0000-\u001f\u007f-\u009f]/g, " ").replace(/\s+/g, " ").trim();
}

// ---------- Couleur du profil ----------

/**
 * Couleurs proposées (même liste que la contrainte profiles_couleur_valide de la base).
 * Teintes claires : le texte foncé posé dessus reste lisible, en thème sombre comme en clair.
 * « orange » est la couleur de la marque (choix par défaut).
 */
export const ACCENTS = [
  { id: "orange", color: "#ff5a36" },
  { id: "ambre", color: "#fbbf24" },
  { id: "vert", color: "#4ade80" },
  { id: "turquoise", color: "#2dd4bf" },
  { id: "bleu", color: "#60a5fa" },
  { id: "violet", color: "#a78bfa" },
  { id: "rose", color: "#f472b6" },
] as const;

export type AccentId = (typeof ACCENTS)[number]["id"];

export function isAccent(value: unknown): value is AccentId {
  return ACCENTS.some((a) => a.id === value);
}

/** Couleur d'affichage (orange de la marque par défaut). */
export function accentColor(id: string | null | undefined): string {
  return ACCENTS.find((a) => a.id === id)?.color ?? ACCENTS[0].color;
}

// ---------- Profil ----------

export interface Profile {
  username: string | null;
  displayName: string | null;
  bio: string | null;
  accent: AccentId | null;
  /** Date de dépôt de la photo (null : pas de photo). */
  avatarUpdatedAt: number | null;
  createdAt: number | null;
}

export const EMPTY_PROFILE: Profile = {
  username: null,
  displayName: null,
  bio: null,
  accent: null,
  avatarUpdatedAt: null,
  createdAt: null,
};

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v : null);
const time = (v: unknown) => {
  if (typeof v !== "string" && typeof v !== "number") return null;
  const n = typeof v === "number" ? v : Date.parse(v);
  return Number.isFinite(n) ? n : null;
};
const num = (v: unknown) => {
  const n = typeof v === "number" ? v : typeof v === "string" && v.trim() ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};

/** Ligne de la table « profiles » → profil (colonnes absentes ou invalides : vides). */
export function profileFromRow(row: Record<string, unknown> | null | undefined): Profile {
  if (!row) return EMPTY_PROFILE;
  return {
    username: str(row.username),
    displayName: str(row.display_name),
    bio: str(row.bio),
    accent: isAccent(row.accent) ? row.accent : null,
    avatarUpdatedAt: time(row.avatar_updated_at),
    createdAt: time(row.created_at),
  };
}

/** Nom montré dans l'interface : nom affiché, sinon @pseudo, sinon l'adresse e-mail. */
export function profileLabel(profile: Pick<Profile, "displayName" | "username"> | null, email: string): string {
  return profile?.displayName || (profile?.username ? `@${profile.username}` : email);
}

/** Lettre de l'avatar sans photo. */
export function profileInitial(profile: Pick<Profile, "displayName" | "username"> | null, email: string): string {
  const source = profile?.displayName || profile?.username || email;
  return (Array.from(source.trim())[0] ?? "?").toUpperCase();
}

// ---------- Statistiques (calculées par la base) ----------

/** Distinctions, dans l'ordre renvoyé par mes_statistiques. */
export const BADGES = [
  "premier_clap",
  "habitue",
  "pepites",
  "machine",
  "marathon",
  "directeur",
  "explorateur",
  "lancee",
  "regulier",
  "fidele",
] as const;
export type BadgeId = (typeof BADGES)[number];

export interface Badge {
  id: BadgeId;
  /** Seuil à atteindre (analyses, moments, secondes, jours…). */
  threshold: number;
  /** Valeur actuelle. */
  value: number;
  /** Date d'obtention (null : pas encore obtenue). */
  achievedAt: number | null;
}

export interface ProfileStats {
  memberSince: number | null;
  /** Analyses IA réussies. */
  analyses: number;
  /** Analyses dont on connaît le nombre de moments (celles faites depuis le 17/11/2026). */
  analysesMeasured: number;
  /** Moments forts proposés par l'IA. */
  moments: number;
  /** Secondes de son transcrites (≈ durée de vidéo analysée). */
  transcribedSeconds: number;
  searches: number;
  visualAnalyses: number;
  guidedAnalyses: number;
  activeDays: number;
  longestStreak: number;
  currentStreak: number;
  firstAnalysisAt: number | null;
  lastActivityAt: number | null;
  bestAnalysis: { moments: number; at: number } | null;
  longestVideo: { seconds: number; at: number } | null;
  /** Mois (AAAA-MM) qui compte le plus d'analyses. */
  bestMonth: { month: string; analyses: number } | null;
  badges: Badge[];
}

const obj = (v: unknown) => (v && typeof v === "object" && !Array.isArray(v) ? (v as Record<string, unknown>) : null);

/** Réponse de mes_statistiques → statistiques (null si la réponse est inutilisable). */
export function statsFromJson(json: unknown): ProfileStats | null {
  const r = obj(json);
  if (!r) return null;
  const best = obj(r.best_analysis);
  const longest = obj(r.longest_video);
  const month = obj(r.best_month);
  const rawBadges = Array.isArray(r.badges) ? r.badges : [];
  const badges: Badge[] = BADGES.map((id) => {
    const b = rawBadges.map(obj).find((x) => x?.id === id);
    return {
      id,
      threshold: Math.max(1, num(b?.threshold) || 1),
      value: num(b?.value),
      achievedAt: time(b?.achieved_at),
    };
  });
  const bestAt = time(best?.at);
  const longestAt = time(longest?.at);
  return {
    memberSince: time(r.member_since),
    analyses: num(r.analyses),
    analysesMeasured: num(r.analyses_measured),
    moments: num(r.moments),
    transcribedSeconds: num(r.transcribed_seconds),
    searches: num(r.searches),
    visualAnalyses: num(r.visual_analyses),
    guidedAnalyses: num(r.guided_analyses),
    activeDays: num(r.active_days),
    longestStreak: num(r.longest_streak),
    currentStreak: num(r.current_streak),
    firstAnalysisAt: time(r.first_analysis_at),
    lastActivityAt: time(r.last_activity_at),
    bestAnalysis: best && bestAt !== null && num(best.moments) > 0 ? { moments: num(best.moments), at: bestAt } : null,
    longestVideo: longest && longestAt !== null && num(longest.seconds) > 0 ? { seconds: num(longest.seconds), at: longestAt } : null,
    bestMonth: month && typeof month.month === "string" && /^\d{4}-\d{2}$/.test(month.month) && num(month.analyses) > 0
      ? { month: month.month, analyses: num(month.analyses) }
      : null,
    badges,
  };
}

/**
 * Temps gagné, estimation prudente expliquée sur la page :
 * - la durée de vidéo analysée (il aurait fallu au moins la regarder une fois pour repérer les passages) ;
 * - plus 5 minutes par moment fort proposé (l'isoler, le recadrer, le sous-titrer à la main).
 * Les analyses d'avant le 17/11/2026 ne comptent pas leurs moments : l'estimation est alors plus basse.
 */
export const MINUTES_PER_MOMENT = 5;
export function timeSavedSeconds(stats: Pick<ProfileStats, "transcribedSeconds" | "moments">): number {
  return Math.max(0, stats.transcribedSeconds) + Math.max(0, stats.moments) * MINUTES_PER_MOMENT * 60;
}

/** Moments par analyse (sur les analyses où ce nombre est connu), arrondi au dixième ; null sans donnée. */
export function momentsPerAnalysis(stats: Pick<ProfileStats, "moments" | "analysesMeasured">): number | null {
  if (stats.analysesMeasured <= 0) return null;
  return Math.round((stats.moments / stats.analysesMeasured) * 10) / 10;
}

// ---------- Niveaux : le nombre de distinctions obtenues ----------

/** Paliers (nombre minimal de distinctions), du métier de l'image. */
export const LEVELS = [
  { id: "spectateur", min: 0 },
  { id: "stagiaire", min: 1 },
  { id: "assistant", min: 3 },
  { id: "monteur", min: 5 },
  { id: "chef", min: 7 },
  { id: "realisateur", min: 9 },
] as const;
export type LevelId = (typeof LEVELS)[number]["id"];

export interface Level {
  /** Numéro affiché (1 pour le premier palier). */
  number: number;
  id: LevelId;
  earned: number;
  /** Palier suivant et distinctions qui manquent (null au dernier palier). */
  next: { id: LevelId; missing: number } | null;
  /** Avancée vers le palier suivant, de 0 à 1 (1 au dernier palier). */
  progress: number;
}

export function levelFor(earned: number): Level {
  const n = Math.max(0, Math.floor(earned));
  let index = 0;
  LEVELS.forEach((l, i) => {
    if (n >= l.min) index = i;
  });
  const current = LEVELS[index];
  const following = LEVELS[index + 1];
  return {
    number: index + 1,
    id: current.id,
    earned: n,
    next: following ? { id: following.id, missing: following.min - n } : null,
    progress: following ? (n - current.min) / (following.min - current.min) : 1,
  };
}

// ---------- Chronologie ----------

export type TimelineEvent =
  | { kind: "joined"; at: number }
  | { kind: "first-analysis"; at: number }
  | { kind: "badge"; at: number; badge: BadgeId };

/**
 * Événements marquants, du plus récent au plus ancien : inscription, première analyse,
 * distinctions obtenues. La première distinction (« premier_clap ») se confond avec la première
 * analyse : elle n'est pas répétée.
 */
export function timelineFor(stats: ProfileStats, joinedAt: number | null): TimelineEvent[] {
  const events: TimelineEvent[] = [];
  const joined = joinedAt ?? stats.memberSince;
  if (joined !== null) events.push({ kind: "joined", at: joined });
  if (stats.firstAnalysisAt !== null) events.push({ kind: "first-analysis", at: stats.firstAnalysisAt });
  for (const b of stats.badges) {
    if (b.achievedAt !== null && b.id !== "premier_clap") events.push({ kind: "badge", at: b.achievedAt, badge: b.id });
  }
  return events.sort((a, b) => b.at - a.at);
}
