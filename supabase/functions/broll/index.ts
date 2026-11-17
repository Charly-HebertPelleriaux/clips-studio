/**
 * Fonction serveur « broll » : recherche de vidéos d'illustration (B-Roll) dans les banques libres
 * de droits Pexels et Pixabay, par leurs API officielles (17 novembre 2026, offres Pro et Ultra).
 *
 * Le navigateur envoie des mots-clés en anglais (au plus 30 par demande : ≈ 10 clips × 3 passages),
 * choisis par l'analyse des moments forts à partir de la transcription déjà faite : AUCUN appel à
 * une IA ici. La fonction renvoie, pour chaque mot-clé, quelques vidéos candidates (aperçu léger,
 * fichier HD, auteur, page d'origine). Le navigateur choisit ensuite la meilleure et télécharge les
 * vidéos lui-même, directement depuis Pexels ou Pixabay (leurs serveurs l'autorisent : en-tête
 * Access-Control-Allow-Origin « * », vérifié le 17/11) : rien ne transite par Supabase.
 *
 * Règles des banques respectées (vérifiées le 17/11 sur leurs pages officielles) :
 * - Pexels : 200 recherches par heure et 20 000 par mois par défaut (illimité gratuitement sur
 *   demande), lien visible vers Pexels là où les résultats s'affichent (fait dans le studio) ;
 * - Pixabay : 100 recherches par minute, résultats gardés 24 h (table broll_cache), pas de
 *   téléchargement en masse (seules les vidéos retenues sont téléchargées, par l'utilisateur),
 *   provenance indiquée là où les résultats s'affichent.
 * - Licences : usage gratuit, commercial et modifié permis, sans obligation de citer l'auteur dans
 *   le clip.
 *
 * Coût : 0 € (API gratuites). Garde-fous : compte Pro ou Ultra (ou développeur), 6 demandes par
 * minute et 400 mots-clés par compte sur 24 h (table broll_requests), résultats partagés 24 h entre
 * tous les comptes (une même recherche = un seul appel par jour). Pexels d'abord (filtre « vidéos
 * verticales »), Pixabay en complément s'il manque des candidats ou si Pexels est saturé.
 *
 * Clés : secrets Supabase PEXELS_API_KEY et PIXABAY_API_KEY (jamais dans le site ni sur GitHub).
 */
import { createAdminClient } from "npm:@supabase/server@1.9.2/core";
import { connectedUser, offerOf, planLabel, type Offer } from "../_shared/account.ts";
import { bodyTooLarge, corsHeaders, json, precheck, tooManyForUser } from "../_shared/http.ts";

/** Mots-clés par demande, longueur d'un mot-clé, garde-fou sur 24 h par compte. */
const MAX_QUERIES = 30;
const MIN_QUERY = 2;
const MAX_QUERY = 60;
const DAILY_QUERIES = 400;
const PER_MINUTE = 6;
const MAX_BODY_BYTES = 16 * 1024;
/** Résultats demandés à chaque banque, candidats gardés par mot-clé. */
const PER_PAGE = 15;
const KEEP = 8;
/** Pixabay n'est interrogé que si Pexels donne moins de candidats que ceci. */
const ENOUGH = 4;
/** Vidéos trop courtes pour illustrer un passage : écartées. */
const MIN_DURATION = 3;
const CACHE_HOURS = 24;
const TIMEOUT_MS = 8_000;
/** Recherches lancées en même temps vers les banques. */
const PARALLEL = 5;

/** Adresses acceptées pour les vidéos et les vignettes (rien d'autre n'est renvoyé au navigateur). */
const MEDIA_HOSTS = ["pexels.com", "vimeo.com", "pixabay.com"];

type Provider = "pexels" | "pixabay";

interface Rendition {
  url: string;
  width: number;
  height: number;
}

/** Vidéo candidate, dans la même forme quelle que soit la banque. */
interface Candidate {
  provider: Provider;
  id: string;
  /** Page de la vidéo sur la banque (crédit, lien). */
  page: string;
  author: string;
  authorUrl: string | null;
  /** Durée, en secondes. */
  duration: number;
  /** Vignette (image fixe). */
  thumb: string;
  /** Fichier léger, pour l'aperçu dans le studio. */
  preview: Rendition;
  /** Fichier assez grand pour un export 1080 × 1920 (téléchargé seulement à l'export). */
  hd: Rendition;
}

const okHost = (url: unknown): url is string => {
  if (typeof url !== "string") return false;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && MEDIA_HOSTS.some((h) => u.hostname === h || u.hostname.endsWith(`.${h}`));
  } catch {
    return false;
  }
};

/** Mot-clé propre : minuscules, lettres, chiffres, espaces et tirets, longueur bornée. */
export function normalizeQuery(raw: string): string {
  return raw
    .toLowerCase()
    .normalize("NFKC")
    .replace(/[^\p{L}\p{N}\s-]/gu, " ")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, MAX_QUERY)
    .trim();
}

/** Fichier HD à télécharger : le plus léger qui remplit encore 1080 × 1920 une fois recadré en 9:16. */
function pickHd(files: Rendition[]): Rendition | null {
  if (!files.length) return null;
  const fills = (f: Rendition) => (f.height >= f.width ? f.width >= 1080 && f.height >= 1920 * 0.9 : f.height >= 1920);
  const area = (f: Rendition) => f.width * f.height;
  const enough = files.filter(fills).sort((a, b) => area(a) - area(b));
  return enough[0] ?? [...files].sort((a, b) => area(b) - area(a))[0];
}

/** Fichier d'aperçu : le plus léger dont le petit côté fait au moins 360 px. */
function pickPreview(files: Rendition[]): Rendition | null {
  const area = (f: Rendition) => f.width * f.height;
  const sorted = [...files].sort((a, b) => area(a) - area(b));
  return sorted.find((f) => Math.min(f.width, f.height) >= 360) ?? sorted[sorted.length - 1] ?? null;
}

// ---------- Pexels ----------

interface PexelsVideo {
  id?: number;
  url?: string;
  duration?: number;
  image?: string;
  user?: { name?: string; url?: string };
  video_files?: { link?: string; width?: number; height?: number; file_type?: string }[];
}

async function searchPexels(key: string, query: string): Promise<Candidate[] | "limit" | null> {
  const url = `https://api.pexels.com/v1/videos/search?query=${encodeURIComponent(query)}&orientation=portrait&size=medium&per_page=${PER_PAGE}`;
  let res: Response;
  try {
    res = await fetch(url, { headers: { Authorization: key }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return null;
  }
  if (res.status === 429) return "limit";
  if (!res.ok) {
    console.error("Pexels", res.status, (await res.text()).slice(0, 200));
    return null;
  }
  const data = (await res.json().catch(() => ({}))) as { videos?: PexelsVideo[] };
  const out: Candidate[] = [];
  for (const v of data.videos ?? []) {
    const files = (v.video_files ?? [])
      .filter((f) => f.file_type === "video/mp4" && okHost(f.link) && Number(f.width) > 0 && Number(f.height) > 0)
      .map((f) => ({ url: f.link as string, width: Number(f.width), height: Number(f.height) }));
    const hd = pickHd(files);
    const preview = pickPreview(files);
    const duration = Number(v.duration);
    if (!hd || !preview || !okHost(v.url) || !okHost(v.image) || !(duration >= MIN_DURATION)) continue;
    out.push({
      provider: "pexels",
      id: String(v.id),
      page: v.url as string,
      author: (v.user?.name ?? "").slice(0, 80) || "Pexels",
      authorUrl: okHost(v.user?.url) ? (v.user?.url as string) : null,
      duration,
      thumb: v.image as string,
      preview,
      hd,
    });
  }
  return out;
}

// ---------- Pixabay ----------

interface PixabayFile {
  url?: string;
  width?: number;
  height?: number;
  thumbnail?: string;
}
interface PixabayVideo {
  id?: number;
  pageURL?: string;
  duration?: number;
  user?: string;
  user_id?: number;
  videos?: Record<"large" | "medium" | "small" | "tiny", PixabayFile | undefined>;
}

async function searchPixabay(key: string, query: string): Promise<Candidate[] | "limit" | null> {
  const url = `https://pixabay.com/api/videos/?key=${encodeURIComponent(key)}&q=${encodeURIComponent(query)}&lang=en&video_type=film&safesearch=true&min_width=1280&per_page=${PER_PAGE}`;
  let res: Response;
  try {
    res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    return null;
  }
  if (res.status === 429) return "limit";
  if (!res.ok) {
    console.error("Pixabay", res.status, (await res.text()).slice(0, 200));
    return null;
  }
  const data = (await res.json().catch(() => ({}))) as { hits?: PixabayVideo[] };
  const out: Candidate[] = [];
  for (const v of data.hits ?? []) {
    const all = (["tiny", "small", "medium", "large"] as const)
      .map((k) => v.videos?.[k])
      .filter((f): f is PixabayFile => Boolean(f && okHost(f.url) && Number(f.width) > 0 && Number(f.height) > 0));
    const files = all.map((f) => ({ url: f.url as string, width: Number(f.width), height: Number(f.height) }));
    const hd = pickHd(files);
    const preview = pickPreview(files);
    const thumb = all.map((f) => f.thumbnail).find(okHost);
    const duration = Number(v.duration);
    if (!hd || !preview || !thumb || !okHost(v.pageURL) || !(duration >= MIN_DURATION)) continue;
    const user = (v.user ?? "").slice(0, 80);
    out.push({
      provider: "pixabay",
      id: String(v.id),
      page: v.pageURL as string,
      author: user || "Pixabay",
      authorUrl: user && v.user_id ? `https://pixabay.com/users/${encodeURIComponent(user)}-${Number(v.user_id)}/` : null,
      duration,
      thumb,
      preview,
      hd,
    });
  }
  return out;
}

// ---------- Cache partagé (24 h) ----------

async function readCache(keys: string[]): Promise<Map<string, Candidate[]>> {
  const out = new Map<string, Candidate[]>();
  if (!keys.length) return out;
  const since = new Date(Date.now() - CACHE_HOURS * 3600_000).toISOString();
  const { data, error } = await createAdminClient().from("broll_cache").select("key, results").in("key", keys).gte("fetched_at", since);
  if (error) console.error("broll_cache (lecture)", error.message);
  for (const row of (data ?? []) as { key: string; results: Candidate[] }[]) out.set(row.key, row.results);
  return out;
}

async function writeCache(rows: { key: string; results: Candidate[] }[]): Promise<void> {
  if (!rows.length) return;
  const now = new Date().toISOString();
  const { error } = await createAdminClient()
    .from("broll_cache")
    .upsert(rows.map((r) => ({ ...r, fetched_at: now })), { onConflict: "key" });
  if (error) console.error("broll_cache (écriture)", error.message);
}

/** Ménage de temps en temps : résultats et compteurs de plus de deux jours. */
async function sweep(): Promise<void> {
  if (Math.random() > 0.02) return;
  const old = new Date(Date.now() - 48 * 3600_000).toISOString();
  const admin = createAdminClient();
  await admin.from("broll_cache").delete().lt("fetched_at", old);
  await admin.from("broll_requests").delete().lt("at", old);
}

/** Mots-clés demandés par ce compte sur les dernières 24 h. */
async function usedToday(userId: string): Promise<number> {
  const since = new Date(Date.now() - 24 * 3600_000).toISOString();
  const { data, error } = await createAdminClient().from("broll_requests").select("queries").eq("user_id", userId).gte("at", since);
  if (error) throw new Error(`broll_requests : ${error.message}`);
  return ((data ?? []) as { queries: number }[]).reduce((n, r) => n + Number(r.queries), 0);
}

/** Exécute `run` sur chaque élément, `limit` à la fois. */
async function pool<T, R>(items: T[], limit: number, run: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = new Array(items.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, async () => {
      while (next < items.length) {
        const i = next++;
        out[i] = await run(items[i]);
      }
    }),
  );
  return out;
}

const allowedPlan = (offer: Offer) => offer.developer || offer.plan === "pro" || offer.plan === "ultra";

Deno.serve(async (req) => {
  const headers = corsHeaders(req.headers.get("Origin"));
  const tooMany = "Trop de recherches de B-Roll en peu de temps. Réessayez dans une minute.";
  const refused = precheck(req, headers, { maxPerMinute: PER_MINUTE * 2, tooManyMessage: tooMany });
  if (refused) return refused;
  if (bodyTooLarge(req, MAX_BODY_BYTES)) return json({ error: "Demande trop longue." }, 413, headers);

  const userId = await connectedUser(req);
  if (!userId) return json({ error: "Connectez-vous pour utiliser les B-Roll automatiques.", code: "auth" }, 401, headers);
  if (tooManyForUser(userId, PER_MINUTE)) return json({ error: tooMany }, 429, headers);

  let offer: Offer;
  try {
    offer = await offerOf(userId);
  } catch (e) {
    console.error(e);
    return json({ error: "Le service de comptes ne répond pas. Réessayez dans un instant." }, 503, headers);
  }
  if (!allowedPlan(offer)) {
    return json(
      { error: `Les B-Roll automatiques sont compris dans les offres Pro et Ultra (votre offre : ${planLabel(offer.plan)}).`, code: "broll-plan" },
      403,
      headers,
    );
  }

  const pexelsKey = Deno.env.get("PEXELS_API_KEY") ?? "";
  const pixabayKey = Deno.env.get("PIXABAY_API_KEY") ?? "";
  if (!pexelsKey && !pixabayKey) {
    return json({ error: "Les banques de vidéos ne sont pas encore configurées.", code: "not-configured" }, 503, headers);
  }

  let body: { queries?: unknown };
  try {
    body = await req.json();
  } catch {
    return json({ error: "Requête illisible." }, 400, headers);
  }
  if (!Array.isArray(body.queries) || body.queries.length === 0 || body.queries.length > MAX_QUERIES) {
    return json({ error: "Recherche invalide." }, 400, headers);
  }
  const queries = [...new Set(body.queries.filter((q): q is string => typeof q === "string").map(normalizeQuery))].filter(
    (q) => q.replace(/[\s-]/g, "").length >= MIN_QUERY,
  );
  if (!queries.length) return json({ error: "Recherche invalide." }, 400, headers);

  // Garde-fou sur 24 h, noté avant les appels (une demande refusée ne compte pas).
  try {
    if ((await usedToday(userId)) + queries.length > DAILY_QUERIES) {
      return json(
        { error: `Limite atteinte : ${DAILY_QUERIES} recherches de B-Roll sur les dernières 24 h. Réessayez plus tard.`, code: "daily-limit" },
        429,
        headers,
      );
    }
    const { error } = await createAdminClient().from("broll_requests").insert({ user_id: userId, queries: queries.length });
    if (error) throw new Error(error.message);
  } catch (e) {
    console.error(e);
    return json({ error: "Le service de comptes ne répond pas. Réessayez dans un instant." }, 503, headers);
  }

  const cache = await readCache(queries.flatMap((q) => [`pexels|${q}`, `pixabay|${q}`]));
  const fresh: { key: string; results: Candidate[] }[] = [];
  let pexelsSaturated = false;
  let calls = 0;

  const results = await pool(queries, PARALLEL, async (q) => {
    let list: Candidate[] = [];
    if (pexelsKey) {
      const key = `pexels|${q}`;
      let found = cache.get(key) ?? null;
      if (!found && !pexelsSaturated) {
        calls++;
        const r = await searchPexels(pexelsKey, q);
        if (r === "limit") pexelsSaturated = true;
        else if (r) {
          found = r;
          fresh.push({ key, results: r });
        }
      }
      list = found ?? [];
    }
    if (pixabayKey && list.length < ENOUGH) {
      const key = `pixabay|${q}`;
      let found = cache.get(key) ?? null;
      if (!found) {
        calls++;
        const r = await searchPixabay(pixabayKey, q);
        if (r && r !== "limit") {
          found = r;
          fresh.push({ key, results: r });
        }
      }
      list = [...list, ...(found ?? [])];
    }
    return [q, list.slice(0, KEEP)] as const;
  });

  await writeCache(fresh);
  void sweep();
  console.log("broll", "mots-clés", queries.length, "appels aux banques", calls, "Pexels saturé", pexelsSaturated);

  return json(
    {
      results: Object.fromEntries(results),
      sources: { pexels: Boolean(pexelsKey), pixabay: Boolean(pixabayKey) },
    },
    200,
    headers,
  );
});
