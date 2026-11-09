/**
 * Outils communs aux fonctions serveur : origines autorisées (CORS) et réponses JSON.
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
    Vary: "Origin",
  };
}

export function isAllowedOrigin(origin: string | null): boolean {
  return origin !== null && allowed.includes(origin);
}

export function json(body: unknown, status: number, headers: Record<string, string>): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...headers, "Content-Type": "application/json; charset=utf-8" },
  });
}

/** Limite simple par adresse IP (en mémoire de l'instance : protection d'appoint). */
const hits = new Map<string, number[]>();
export function tooManyRequests(req: Request, maxPerMinute: number): boolean {
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ?? "inconnue";
  const now = Date.now();
  const recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  recent.push(now);
  hits.set(ip, recent);
  return recent.length > maxPerMinute;
}
