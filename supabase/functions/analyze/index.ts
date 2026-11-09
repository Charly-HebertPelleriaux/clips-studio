/**
 * Fonction serveur « analyze » : lit la transcription horodatée d'une vidéo et demande à
 * Gemini les passages qui feront les meilleurs clips courts (note, titre, raison, accroche).
 *
 * Seul le texte transcrit est envoyé (jamais la vidéo ni le son).
 * La clé Gemini reste ici, dans les secrets Supabase (GEMINI_API_KEY).
 * Le modèle se change sans toucher au code avec le secret GEMINI_MODEL.
 */
import { connectedUser, DAILY_ANALYSES, offerOf, planLabel, recordUsage, usedToday, type Offer } from "../_shared/account.ts";
import { corsHeaders, isAllowedOrigin, json, tooManyRequests } from "../_shared/http.ts";

const MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
const MAX_LINES = 8000;
const MAX_CHARS = 600_000;

interface Line {
  t: number;
  text: string;
}
interface Body {
  language: "fr" | "en" | null;
  duration: number;
  lines: Line[];
  minSeconds: number;
  maxSeconds: number;
  count: number;
}

const SCHEMA = {
  type: "OBJECT",
  properties: {
    moments: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          start: { type: "NUMBER" },
          end: { type: "NUMBER" },
          score: { type: "INTEGER" },
          title: { type: "STRING" },
          reason: { type: "STRING" },
          hook: { type: "STRING" },
        },
        required: ["start", "end", "score", "title", "reason", "hook"],
      },
    },
  },
  required: ["moments"],
};

function instructions(b: Body): string {
  const lang = b.language === "en" ? "anglais" : "français";
  return `Tu es un monteur expert des formats courts verticaux (TikTok, Instagram Reels, YouTube Shorts).
À partir de la transcription horodatée d'une vidéo longue, choisis les passages qui feront les meilleurs clips autonomes.

Critères : une accroche forte dès les premières secondes, une idée complète (début et fin naturels, aucune phrase coupée), de l'émotion, de la surprise, une opinion tranchée, une information utile ou une chute.
À éviter : introductions, remerciements, publicités, passages qui n'ont de sens qu'avec le reste de la vidéo.

Règles :
- Chaque passage dure entre ${b.minSeconds} et ${b.maxSeconds} secondes.
- start et end sont en secondes, au début et à la fin de phrases de la transcription.
- Aucun chevauchement entre passages.
- Au plus ${b.count} passages, du meilleur au moins bon. Moins s'il n'y a pas assez de bons passages.
- score : entier de 0 à 100, potentiel de réussite estimé. Sois exigeant : 80 et plus seulement pour un passage exceptionnel.
- title : 3 à 8 mots. reason : une phrase qui explique pourquoi ce passage accroche.
- hook : texte d'accroche affiché à l'écran, 4 à 12 mots, sans hashtag ni emoji, qui donne envie de regarder sans tout dévoiler.
- Rédige title, reason et hook en ${lang}.
- N'invente rien qui ne soit pas dans la transcription.`;
}

function validBody(v: unknown): v is Body {
  const b = v as Body;
  return (
    !!b &&
    Number.isFinite(b.duration) &&
    b.duration > 0 &&
    Array.isArray(b.lines) &&
    b.lines.length > 0 &&
    b.lines.length <= MAX_LINES &&
    b.lines.every((l) => Number.isFinite(l?.t) && typeof l?.text === "string") &&
    Number.isFinite(b.minSeconds) &&
    Number.isFinite(b.maxSeconds) &&
    b.minSeconds > 0 &&
    b.maxSeconds >= b.minSeconds &&
    Number.isInteger(b.count) &&
    b.count >= 1 &&
    b.count <= 20
  );
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = corsHeaders(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, headers);
  if (!isAllowedOrigin(origin)) return json({ error: "Origine non autorisée." }, 403, headers);
  if (tooManyRequests(req, 6)) {
    return json({ error: "Trop d'analyses en peu de temps. Réessayez dans une minute." }, 429, headers);
  }

  // Réservé aux comptes ; le nombre de moments proposés dépend de l'offre.
  const userId = await connectedUser(req);
  if (!userId) return json({ error: "Connectez-vous pour utiliser l'analyse.", code: "auth" }, 401, headers);
  let used: number;
  let offer: Offer;
  try {
    [used, offer] = await Promise.all([usedToday(userId, "analyze"), offerOf(userId)]);
  } catch (e) {
    console.error(e);
    return json({ error: "Le service de comptes ne répond pas. Réessayez dans un instant." }, 503, headers);
  }
  if (used >= DAILY_ANALYSES) {
    return json(
      { error: `Limite atteinte : ${DAILY_ANALYSES} analyses sur les dernières 24 h. Réessayez plus tard.`, code: "daily-limit" },
      429,
      headers,
    );
  }

  const key = Deno.env.get("GEMINI_API_KEY");
  if (!key) return json({ error: "La clé du service d'analyse n'est pas configurée." }, 500, headers);

  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return json({ error: "Requête illisible." }, 400, headers);
  }
  if (!validBody(body)) return json({ error: "Transcription invalide." }, 400, headers);
  if (body.duration > offer.maxVideoMinutes * 60 + 1) {
    return json(
      {
        error: `Vidéo trop longue pour l'offre ${planLabel(offer.plan)} : ${offer.maxVideoMinutes} min au maximum pour l'IA.`,
        code: "video-too-long",
      },
      403,
      headers,
    );
  }
  // Nombre de moments fixé par l'offre, quoi que demande l'application.
  body.count = offer.momentsPerAnalysis;
  const transcript = body.lines.map((l) => `[${l.t.toFixed(1)}] ${l.text}`).join("\n");
  if (transcript.length > MAX_CHARS) return json({ error: "Transcription trop longue." }, 413, headers);

  let res: Response;
  try {
    res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": key },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: instructions(body) }] },
        contents: [
          {
            role: "user",
            parts: [{ text: `Durée totale : ${body.duration.toFixed(1)} s.\n\nTranscription :\n${transcript}` }],
          },
        ],
        generationConfig: { responseMimeType: "application/json", responseSchema: SCHEMA },
      }),
    });
  } catch {
    return json({ error: "Le service d'analyse est injoignable." }, 502, headers);
  }
  if (res.status === 429) {
    return json({ error: "Quota d'analyse atteint pour le moment. Réessayez plus tard." }, 429, headers);
  }
  if (!res.ok) {
    console.error("Gemini", res.status, (await res.text()).slice(0, 500));
    return json({ error: `Le service d'analyse a refusé la demande (${res.status}).` }, 502, headers);
  }

  const data = (await res.json()) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  try {
    const parsed = JSON.parse(text) as { moments?: unknown[] };
    await recordUsage(userId, "analyze", 1);
    return json({ model: MODEL, moments: Array.isArray(parsed.moments) ? parsed.moments : [] }, 200, headers);
  } catch {
    console.error("Réponse Gemini illisible", data.candidates?.[0]?.finishReason, text.slice(0, 300));
    return json({ error: "La réponse du service d'analyse est illisible. Réessayez." }, 502, headers);
  }
});
