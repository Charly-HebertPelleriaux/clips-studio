/**
 * Outils communs aux fonctions serveur : origines autorisées (CORS), réponses JSON,
 * limites de fréquence et de taille.
 *
 * Seule l'adresse du site peut appeler les fonctions depuis un navigateur. Ce n'est pas une
 * protection absolue (un programme peut imiter l'adresse) : la vraie protection est le compte
 * (voir account.ts), avec en plus des limites de taille et de fréquence.
 */

const allowed = (Deno.env.get("ALLOWED_ORIGINS") ?? "http://localhost:3000")
  .split(",")
  .map((s) => s.trim())
  .filter(Boolean);

export function corsHeaders(origin: string | null): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": origin && allowed.includes(origin) ? origin : allowed[0],
    "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
    // Le navigateur garde la réponse du « pré-vol » 2 h (Chrome plafonne à 2 h) : sans cela, chaque
    // tranche de son et chaque analyse coûtaient deux requêtes au lieu d'une.
    "Access-Control-Max-Age": "7200",
    Vary: "Origin",
  };
}

export function isAllowedOrigin(origin: string | null): boolean {
  return origin !== null && allowed.includes(origin);
}

export function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...headers,
      "Content-Type": "application/json; charset=utf-8",
      "X-Content-Type-Options": "nosniff",
      // Transcriptions et analyses propres à un compte : jamais gardées par un cache intermédiaire.
      "Cache-Control": "no-store",
    },
  });
}

/**
 * Limite simple par clé (adresse IP ou compte), en mémoire de l'instance : protection d'appoint.
 * Les entrées périmées sont retirées au fil de l'eau (la mémoire de l'instance ne grossit pas).
 */
const hits = new Map<string, number[]>();
let lastSweep = 0;
function tooMany(key: string, maxPerMinute: number): boolean {
  const now = Date.now();
  if (now - lastSweep > 60_000) {
    for (const [k, times] of hits) if (times.every((t) => now - t >= 60_000)) hits.delete(k);
    lastSweep = now;
  }
  const recent = (hits.get(key) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(key, recent);
  return recent.length > maxPerMinute;
}

/** Par adresse IP (avant la vérification du compte). */
export function tooManyRequests(req: Request, maxPerMinute: number): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "inconnue";
  return tooMany(`ip:${ip}`, maxPerMinute);
}

/**
 * Par compte (après la vérification du jeton). L'adresse IP peut être falsifiée ou partagée ;
 * l'identifiant du compte, lui, est garanti par la signature du jeton.
 */
export function tooManyForUser(userId: string, maxPerMinute: number): boolean {
  return tooMany(`user:${userId}`, maxPerMinute);
}

/**
 * Corps annoncé trop gros : refusé AVANT de le lire (sinon la fonction lit tout en mémoire).
 * Sans en-tête Content-Length, la limite est vérifiée après lecture par chaque fonction.
 */
export function bodyTooLarge(req: Request, maxBytes: number): boolean {
  const announced = Number(req.headers.get("content-length"));
  return Number.isFinite(announced) && announced > maxBytes;
}

/**
 * Contrôles communs à l'entrée de chaque fonction : pré-vol CORS, méthode, origine, fréquence.
 * Renvoie la réponse de refus, ou null si la demande peut continuer.
 */
export function precheck(
  req: Request,
  headers: Record<string, string>,
  options: { maxPerMinute: number; tooManyMessage: string },
): Response | null {
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, headers);
  if (!isAllowedOrigin(req.headers.get("Origin"))) return json({ error: "Origine non autorisée." }, 403, headers);
  if (tooManyRequests(req, options.maxPerMinute)) return json({ error: options.tooManyMessage }, 429, headers);
  return null;
}
