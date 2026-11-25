/**
 * Suivi des performances réelles des clips publiés : saisie, contrôle et rattachement au clip.
 *
 * L'utilisateur recopie, après publication, les chiffres que TikTok, Instagram ou YouTube lui
 * montrent (vues, j'aime, durée moyenne vue…). Aucune interface des réseaux sociaux n'est appelée
 * (rien de payant, aucune autorisation à donner) et rien d'autre n'est demandé : ni lien vers la
 * publication, ni nom de compte.
 *
 * Chaque relevé est rattaché au clip d'origine (identifiants du projet et du clip) et garde une
 * « photo » de sa note au moment de la saisie (note sur 100, sous-notes des critères, grille
 * utilisée) : l'analyse compare donc toujours ce que Clips Studio avait prédit à ce qui s'est
 * réellement passé, même si le clip est modifié ou réanalysé ensuite.
 *
 * Enregistrement : table « clip_performances » de Supabase (lib/cloud-performances.ts), une ligne
 * par clip et par plateforme. Les comparaisons et les statistiques sont dans performance-stats.ts.
 * Toutes les fonctions de ce fichier sont pures (tests/performance.test.ts).
 */
import { t } from "../i18n";
import { CRITERIA, type CriterionId } from "./ai/editorial";
import type { Moment } from "./ai/moments";
import type { Clip } from "./edit-plan";
import { outputDuration } from "./tighten";

// ---------- Plateformes et indicateurs ----------

export type Platform = "tiktok" | "instagram" | "youtube" | "other";
export const PLATFORMS: Platform[] = ["tiktok", "instagram", "youtube", "other"];

export function isPlatform(v: unknown): v is Platform {
  return typeof v === "string" && (PLATFORMS as string[]).includes(v);
}

/** Indicateurs comparables d'un clip à l'autre (sur une même plateforme). */
export type MetricId = "views" | "engagement" | "watch" | "retention" | "completion";
export const METRICS: MetricId[] = ["views", "engagement", "watch", "retention", "completion"];

export function isMetric(v: unknown): v is MetricId {
  return typeof v === "string" && (METRICS as string[]).includes(v);
}

/**
 * Adresse de la page Performances : projet filtré, saisie d'un clip ouverte, plateforme choisie
 * (depuis l'historique ou une carte de la page Résultats).
 */
export function performanceHref(params: { projectId?: string; clipId?: string; platform?: Platform } = {}): string {
  const q = new URLSearchParams();
  if (params.projectId) q.set("projet", params.projectId);
  if (params.clipId) q.set("clip", params.clipId);
  if (params.platform) q.set("plateforme", params.platform);
  const s = q.toString();
  return s ? `/performances?${s}` : "/performances";
}

// ---------- Ce qui est enregistré ----------

/** Note du clip au moment de la saisie. */
export interface ScoreSnapshot {
  /** Note initiale, sur 100. */
  score: number;
  /** D'où vient la note : grille éditoriale, analyse plus ancienne, ou choix au son. */
  basis: "editorial" | "legacy" | "sound";
  /** Sous-notes sur 10 de la grille (analyse éditoriale seulement). */
  criteria?: Partial<Record<CriterionId, number>>;
  /** Pondérations de la grille utilisée (sur 100). */
  weights?: Partial<Record<CriterionId, number>>;
  /** Points retirés (pénalités, 40 au plus) et ajoutés (sons et réactions reconnus). */
  penalty?: number;
  bonus?: number;
  /** Format éditorial jugé le plus adapté et angle de l'accroche. */
  format?: string;
  hookAngle?: string;
}

/** Ce qu'on garde du clip avec le relevé (pour l'afficher même si le projet a quitté l'historique). */
export interface ClipSnapshot {
  projectTitle: string;
  /** Titre du moment, sinon texte de l'accroche. */
  label: string;
  /** Durée du clip exporté, en secondes (silences retirés compris). */
  duration: number;
  /** Début du clip dans la vidéo source (secondes). */
  start: number;
  score?: ScoreSnapshot;
}

export interface PerformanceEntry {
  projectId: string;
  clipId: string;
  platform: Platform;
  /** Date de publication (AAAA-MM-JJ). */
  publishedOn: string;
  /** Date du relevé des chiffres. */
  measuredAt: number;
  views: number;
  likes: number | null;
  comments: number | null;
  shares: number | null;
  /** Durée moyenne de visionnage, en secondes. */
  avgWatchSeconds: number | null;
  /** Taux de rétention et de complétion, en % (tels qu'affichés par la plateforme). */
  retentionPct: number | null;
  completionPct: number | null;
  snapshot: ClipSnapshot;
  createdAt: number;
  updatedAt: number;
}

/** Identifiant d'un relevé : un par clip et par plateforme. */
export const entryKey = (e: Pick<PerformanceEntry, "projectId" | "clipId" | "platform">) =>
  `${e.projectId}|${e.clipId}|${e.platform}`;

// ---------- Photo de la note ----------

const round1 = (v: number) => Math.round(v * 10) / 10;
const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v));

/** Note d'un moment telle qu'elle est gardée avec le relevé. */
export function scoreSnapshot(m: Pick<Moment, "score" | "editorial" | "origin" | "hookAngle" | "hook" | "reason">): ScoreSnapshot {
  const score = Math.round(clamp(Number(m.score) || 0, 0, 100));
  const e = m.editorial;
  if (!e) {
    // Même règle que « Pourquoi cette note ? » (explain.ts) pour reconnaître un passage choisi au son.
    const sound = m.origin === "sound" || (!m.hook && /parole exploitable/.test(m.reason ?? ""));
    return { score, basis: sound ? "sound" : "legacy" };
  }
  const criteria: Partial<Record<CriterionId, number>> = {};
  const weights: Partial<Record<CriterionId, number>> = {};
  for (const c of CRITERIA) {
    const v = e.scores?.[c.id];
    if (typeof v === "number" && Number.isFinite(v)) criteria[c.id] = round1(clamp(v, 0, 10));
    weights[c.id] = e.weights?.[c.id] ?? c.weight;
  }
  const penalty = Math.min(40, (e.penalties ?? []).reduce((s, p) => s + (Number(p.points) || 0), 0));
  const bonus = (e.soundBonus ?? 0) + (e.reactionBonus ?? 0);
  return {
    score,
    basis: "editorial",
    criteria,
    weights,
    ...(penalty ? { penalty } : {}),
    ...(bonus ? { bonus } : {}),
    ...(e.formats?.[0] ? { format: e.formats[0].id } : {}),
    ...(m.hookAngle ? { hookAngle: m.hookAngle } : {}),
  };
}

/**
 * Moment d'où vient un clip : même passage, ou celui qui recouvre le mieux le clip (au moins la
 * moitié de sa durée : le clip a pu être raccourci ou allongé dans le studio).
 */
export function momentForClip<M extends Pick<Moment, "start" | "end">>(clip: Pick<Clip, "start" | "end">, moments: readonly M[]): M | null {
  let best: M | null = null;
  let bestShare = 0;
  const length = Math.max(0.001, clip.end - clip.start);
  for (const m of moments) {
    const shared = Math.min(clip.end, m.end) - Math.max(clip.start, m.start);
    const share = shared / Math.max(length, m.end - m.start);
    if (share > bestShare) {
      best = m;
      bestShare = share;
    }
  }
  return bestShare >= 0.5 ? best : null;
}

/** Nom lisible d'un clip : titre du moment, sinon accroche, sinon « Clip n ». */
export function clipLabel(clip: Pick<Clip, "hook">, moment: Pick<Moment, "title"> | null, number: number): string {
  const text = (moment?.title || clip.hook?.text || "").replace(/\s+/g, " ").trim();
  return (text || t.performance.clipNumber(number)).slice(0, 140);
}

/** Photo du clip gardée avec le relevé. */
export function clipSnapshot(
  clip: Clip,
  ctx: { projectTitle: string; number: number; moment: Moment | null },
): ClipSnapshot {
  return {
    projectTitle: ctx.projectTitle.slice(0, 160),
    label: clipLabel(clip, ctx.moment, ctx.number),
    duration: round1(outputDuration(clip)),
    start: round1(clip.start),
    ...(ctx.moment ? { score: scoreSnapshot(ctx.moment) } : {}),
  };
}

// ---------- Saisie ----------

/** Champs du formulaire, tels que saisis (texte). */
export interface PerformanceForm {
  platform: Platform;
  publishedOn: string;
  measuredOn: string;
  views: string;
  likes: string;
  comments: string;
  shares: string;
  avgWatch: string;
  retention: string;
  completion: string;
}

export type FormField = Exclude<keyof PerformanceForm, "platform">;

/** Date du jour, au format des champs de date (AAAA-MM-JJ), dans le fuseau de l'utilisateur. */
export function isoDay(date: Date): string {
  const p = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${p(date.getMonth() + 1)}-${p(date.getDate())}`;
}

/** Formulaire vide, ou rempli avec un relevé existant. */
export function formFrom(entry: PerformanceEntry | null, platform: Platform, today: Date): PerformanceForm {
  const s = (v: number | null) => (v === null ? "" : String(v).replace(".", t.units.decimal));
  return {
    platform: entry?.platform ?? platform,
    publishedOn: entry?.publishedOn ?? "",
    measuredOn: entry ? isoDay(new Date(entry.measuredAt)) : isoDay(today),
    views: entry ? String(entry.views) : "",
    likes: s(entry?.likes ?? null),
    comments: s(entry?.comments ?? null),
    shares: s(entry?.shares ?? null),
    avgWatch: s(entry?.avgWatchSeconds ?? null),
    retention: s(entry?.retentionPct ?? null),
    completion: s(entry?.completionPct ?? null),
  };
}

const SPACES = /[\s  ']/g;

/**
 * Nombre entier saisi : « 12400 », « 12 400 », « 12.400 », « 1,2 k », « 3M » (comme les
 * plateformes l'affichent). null si vide, NaN si illisible.
 */
export function parseCount(input: string): number | null {
  const s = input.replace(SPACES, "").toLowerCase();
  if (!s) return null;
  const suffixed = /^(\d+(?:[.,]\d+)?)([km])$/.exec(s);
  if (suffixed) {
    const v = Number(suffixed[1].replace(",", ".")) * (suffixed[2] === "k" ? 1_000 : 1_000_000);
    return Math.round(v);
  }
  // Séparateurs de milliers (point ou virgule suivis de groupes de 3 chiffres).
  if (/^\d{1,3}([.,]\d{3})+$/.test(s)) return Number(s.replace(/[.,]/g, ""));
  if (/^\d+$/.test(s)) return Number(s);
  return NaN;
}

/** Nombre décimal saisi (« 12,5 », « 12.5 », « 45 % », « 15 s »). null si vide, NaN si illisible. */
export function parseDecimal(input: string): number | null {
  const s = input.replace(SPACES, "").replace(/%$/, "").replace(/s$/i, "").replace(",", ".");
  if (!s) return null;
  return /^\d+(\.\d+)?$/.test(s) ? Number(s) : NaN;
}

/** Durée saisie en secondes : « 12,5 », « 12 s » ou « 0:12 ». null si vide, NaN si illisible. */
export function parseSeconds(input: string): number | null {
  const s = input.replace(SPACES, "");
  const clock = /^(\d+):([0-5]\d(?:[.,]\d+)?)$/.exec(s);
  if (clock) return Number(clock[1]) * 60 + Number(clock[2].replace(",", "."));
  return parseDecimal(s);
}

const DAY_MS = 24 * 60 * 60 * 1000;
const MAX_COUNT = 100_000_000_000;

/** Jour (AAAA-MM-JJ) → instant à midi UTC (évite les décalages de fuseau). */
export function dayToTime(day: string): number {
  return /^\d{4}-\d{2}-\d{2}$/.test(day) ? Date.parse(`${day}T12:00:00Z`) : NaN;
}

export interface FormCheck {
  /** Relevé prêt à enregistrer (null s'il reste une erreur). */
  values: Omit<PerformanceEntry, "projectId" | "clipId" | "snapshot" | "createdAt" | "updatedAt"> | null;
  /** Erreurs bloquantes, par champ. */
  errors: Partial<Record<FormField, string>>;
  /** Points à vérifier (non bloquants) : chiffres inhabituels, relevé très récent… */
  warnings: string[];
}

/** Contrôle la saisie. `clipDuration` : durée du clip exporté (secondes), pour vérifier la durée vue. */
export function checkForm(form: PerformanceForm, clipDuration: number, now: Date): FormCheck {
  const errors: Partial<Record<FormField, string>> = {};
  const warnings: string[] = [];
  const tx = t.performance.check;

  const count = (field: "views" | "likes" | "comments" | "shares", required: boolean): number | null => {
    const v = parseCount(form[field]);
    if (v === null) {
      if (required) errors[field] = tx.required;
      return null;
    }
    if (!Number.isFinite(v) || v < 0) errors[field] = tx.notCount;
    else if (v > MAX_COUNT) errors[field] = tx.tooLarge;
    else return v;
    return null;
  };
  const percent = (field: "retention" | "completion"): number | null => {
    const v = parseDecimal(form[field]);
    if (v === null) return null;
    if (!Number.isFinite(v)) errors[field] = tx.notNumber;
    else if (v > 100) errors[field] = tx.percentRange;
    else return round1(v);
    return null;
  };

  const views = count("views", true);
  const likes = count("likes", false);
  const comments = count("comments", false);
  const shares = count("shares", false);
  const retentionPct = percent("retention");
  const completionPct = percent("completion");

  let avgWatchSeconds: number | null = null;
  const watch = parseSeconds(form.avgWatch);
  if (watch !== null) {
    if (!Number.isFinite(watch)) errors.avgWatch = tx.notDuration;
    else if (watch > 36_000) errors.avgWatch = tx.tooLarge;
    else avgWatchSeconds = round1(watch);
  }

  const today = dayToTime(isoDay(now));
  const published = dayToTime(form.publishedOn);
  const measured = dayToTime(form.measuredOn);
  if (!form.publishedOn) errors.publishedOn = tx.required;
  else if (!Number.isFinite(published) || published < dayToTime("2005-01-01")) errors.publishedOn = tx.notDate;
  else if (published > today) errors.publishedOn = tx.future;
  if (!form.measuredOn) errors.measuredOn = tx.required;
  else if (!Number.isFinite(measured)) errors.measuredOn = tx.notDate;
  else if (measured > today) errors.measuredOn = tx.future;
  else if (Number.isFinite(published) && measured < published) errors.measuredOn = tx.beforePublished;

  // Chiffres inhabituels : signalés, jamais bloqués (la plateforme peut compter autrement).
  if (views !== null) {
    if (likes !== null && likes > views) warnings.push(tx.moreLikesThanViews);
    if (shares !== null && shares > views) warnings.push(tx.moreSharesThanViews);
    if (comments !== null && comments > views) warnings.push(tx.moreCommentsThanViews);
  }
  if (avgWatchSeconds !== null && clipDuration > 0 && avgWatchSeconds > clipDuration * 1.5) {
    warnings.push(tx.watchLongerThanClip(Math.round(clipDuration)));
  }
  if (errors.publishedOn === undefined && errors.measuredOn === undefined && Number.isFinite(published) && Number.isFinite(measured)) {
    const age = Math.round((measured - published) / DAY_MS);
    if (age < MIN_AGE_DAYS) warnings.push(tx.tooRecent(MIN_AGE_DAYS));
  }

  const ok = Object.keys(errors).length === 0 && views !== null;
  return {
    values: ok
      ? {
          platform: form.platform,
          publishedOn: form.publishedOn,
          // Relevé du jour : l'heure actuelle ; autre jour : midi (pour l'âge du clip, le jour suffit).
          measuredAt: form.measuredOn === isoDay(now) ? now.getTime() : measured,
          views: views!,
          likes,
          comments,
          shares,
          avgWatchSeconds,
          retentionPct,
          completionPct,
        }
      : null,
    errors,
    warnings,
  };
}

/**
 * Âge minimal d'un relevé pour entrer dans les comparaisons : les premiers jours, les vues
 * changent encore beaucoup. Conseil donné à la saisie : relever les chiffres 7 jours après.
 */
export const MIN_AGE_DAYS = 3;
export const ADVISED_AGE_DAYS = 7;

// ---------- Indicateurs calculés ----------

/** Âge du clip au moment du relevé, en jours entiers. */
export function ageDays(e: Pick<PerformanceEntry, "publishedOn" | "measuredAt">): number {
  const published = dayToTime(e.publishedOn);
  if (!Number.isFinite(published)) return 0;
  const measured = dayToTime(isoDay(new Date(e.measuredAt)));
  return Math.max(0, Math.round((measured - published) / DAY_MS));
}

/** Interactions (j'aime + commentaires + partages) rapportées aux vues ; null sans j'aime ou sans vues. */
export function engagementRate(e: Pick<PerformanceEntry, "views" | "likes" | "comments" | "shares">): number | null {
  if (e.views <= 0 || e.likes === null) return null;
  return (e.likes + (e.comments ?? 0) + (e.shares ?? 0)) / e.views;
}

/** Durée moyenne vue rapportée à la durée du clip (1 = vu en entier en moyenne) ; null si inconnue. */
export function watchRatio(e: Pick<PerformanceEntry, "avgWatchSeconds" | "snapshot">): number | null {
  if (e.avgWatchSeconds === null || !(e.snapshot.duration > 0)) return null;
  return e.avgWatchSeconds / e.snapshot.duration;
}

/** Valeur d'un indicateur pour un relevé (null : non renseigné). */
export function metricValue(e: PerformanceEntry, metric: MetricId): number | null {
  switch (metric) {
    case "views":
      return e.views;
    case "engagement":
      return engagementRate(e);
    case "watch":
      return watchRatio(e);
    case "retention":
      return e.retentionPct;
    case "completion":
      return e.completionPct;
  }
}

// ---------- Ligne de la table « clip_performances » ----------

export interface PerformanceRow {
  project_id: string;
  clip_id: string;
  platform: string;
  published_on: string;
  measured_at: string;
  views: number | string;
  likes: number | string | null;
  comments: number | string | null;
  shares: number | string | null;
  avg_watch_seconds: number | null;
  retention_pct: number | null;
  completion_pct: number | null;
  snapshot: unknown;
  created_at: string;
  updated_at: string;
}

const num = (v: unknown): number | null => (v === null || v === undefined || v === "" ? null : Number.isFinite(Number(v)) ? Number(v) : null);

export function toPerformanceRow(e: PerformanceEntry): PerformanceRow {
  return {
    project_id: e.projectId,
    clip_id: e.clipId,
    platform: e.platform,
    published_on: e.publishedOn,
    measured_at: new Date(e.measuredAt).toISOString(),
    views: e.views,
    likes: e.likes,
    comments: e.comments,
    shares: e.shares,
    avg_watch_seconds: e.avgWatchSeconds,
    retention_pct: e.retentionPct,
    completion_pct: e.completionPct,
    snapshot: e.snapshot,
    created_at: new Date(e.createdAt).toISOString(),
    updated_at: new Date(e.updatedAt).toISOString(),
  };
}

/** Photo relue depuis la base : on ne garde que ce qui a la bonne forme. */
function readSnapshot(raw: unknown): ClipSnapshot {
  const s = (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>;
  const str = (v: unknown, max: number) => (typeof v === "string" ? v.slice(0, max) : "");
  const snapshot: ClipSnapshot = {
    projectTitle: str(s.projectTitle, 160),
    label: str(s.label, 140),
    duration: num(s.duration) ?? 0,
    start: num(s.start) ?? 0,
  };
  const sc = s.score as Record<string, unknown> | undefined;
  if (sc && typeof sc === "object" && num(sc.score) !== null) {
    const basis = sc.basis === "editorial" || sc.basis === "sound" ? sc.basis : "legacy";
    const pick = (o: unknown, min: number, max: number) => {
      if (!o || typeof o !== "object") return undefined;
      const out: Partial<Record<CriterionId, number>> = {};
      for (const c of CRITERIA) {
        const v = num((o as Record<string, unknown>)[c.id]);
        if (v !== null && v >= min && v <= max) out[c.id] = v;
      }
      return Object.keys(out).length ? out : undefined;
    };
    const criteria = pick(sc.criteria, 0, 10);
    const weights = pick(sc.weights, 0, 100);
    snapshot.score = {
      score: clamp(num(sc.score)!, 0, 100),
      basis,
      ...(criteria ? { criteria } : {}),
      ...(weights ? { weights } : {}),
      ...(num(sc.penalty) ? { penalty: num(sc.penalty)! } : {}),
      ...(num(sc.bonus) ? { bonus: num(sc.bonus)! } : {}),
      ...(typeof sc.format === "string" ? { format: sc.format } : {}),
      ...(typeof sc.hookAngle === "string" ? { hookAngle: sc.hookAngle } : {}),
    };
  }
  return snapshot;
}

/** Ligne de la base → relevé (null si la ligne est inutilisable). */
export function fromPerformanceRow(r: PerformanceRow): PerformanceEntry | null {
  const views = num(r.views);
  if (!isPlatform(r.platform) || views === null || !r.project_id || !r.clip_id) return null;
  return {
    projectId: r.project_id,
    clipId: r.clip_id,
    platform: r.platform,
    publishedOn: String(r.published_on).slice(0, 10),
    measuredAt: Date.parse(r.measured_at),
    views,
    likes: num(r.likes),
    comments: num(r.comments),
    shares: num(r.shares),
    avgWatchSeconds: num(r.avg_watch_seconds),
    retentionPct: num(r.retention_pct),
    completionPct: num(r.completion_pct),
    snapshot: readSnapshot(r.snapshot),
    createdAt: Date.parse(r.created_at),
    updatedAt: Date.parse(r.updated_at),
  };
}

/** Ajoute ou remplace un relevé (du plus récent au plus ancien). */
export function upsertEntry(list: PerformanceEntry[], entry: PerformanceEntry): PerformanceEntry[] {
  const key = entryKey(entry);
  return [entry, ...list.filter((e) => entryKey(e) !== key)].sort((a, b) => b.measuredAt - a.measuredAt);
}
