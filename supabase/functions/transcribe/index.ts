/**
 * Fonction serveur « transcribe » : reçoit une tranche de son (≤ 20 Mo) et la fait
 * transcrire par Groq (Whisper large v3 turbo), avec l'instant de chaque mot.
 *
 * La clé Groq reste ici, dans les secrets Supabase (GROQ_API_KEY) : jamais dans le site.
 * Groq ne conserve pas le son par défaut ; cette fonction ne l'enregistre nulle part.
 */
import { connectedUser, DAILY_LIMITS, recordUsage, usedToday } from "../_shared/account.ts";
import { corsHeaders, isAllowedOrigin, json, tooManyRequests } from "../_shared/http.ts";

const GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const MODEL = "whisper-large-v3-turbo";
const MAX_BYTES = 20 * 1024 * 1024;

interface GroqWord {
  word: string;
  start: number;
  end: number;
}
interface GroqSegment {
  start: number;
  end: number;
  text: string;
  no_speech_prob?: number;
}

Deno.serve(async (req) => {
  const origin = req.headers.get("Origin");
  const headers = corsHeaders(origin);
  if (req.method === "OPTIONS") return new Response("ok", { headers });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405, headers);
  if (!isAllowedOrigin(origin)) return json({ error: "Origine non autorisée." }, 403, headers);
  if (tooManyRequests(req, 30)) {
    return json({ error: "Trop de demandes en peu de temps. Réessayez dans une minute." }, 429, headers);
  }

  // Réservé aux comptes, avec une limite par jour.
  const userId = await connectedUser(req);
  if (!userId) {
    return json({ error: "Connectez-vous pour utiliser la transcription.", code: "auth" }, 401, headers);
  }
  let used: number;
  try {
    used = await usedToday(userId, "transcribe");
  } catch (e) {
    console.error(e);
    return json({ error: "Le service de comptes ne répond pas. Réessayez dans un instant." }, 503, headers);
  }
  if (used >= DAILY_LIMITS.transcribe) {
    return json(
      {
        error: `Limite atteinte : ${DAILY_LIMITS.transcribe / 3600} h de son transcrites sur les dernières 24 h. Réessayez plus tard.`,
        code: "daily-limit",
      },
      429,
      headers,
    );
  }

  const key = Deno.env.get("GROQ_API_KEY");
  if (!key) return json({ error: "La clé du service de transcription n'est pas configurée." }, 500, headers);

  let form: FormData;
  try {
    form = await req.formData();
  } catch {
    return json({ error: "Requête illisible." }, 400, headers);
  }
  const file = form.get("file");
  if (!(file instanceof File)) return json({ error: "Aucun fichier son reçu." }, 400, headers);
  if (file.size > MAX_BYTES) return json({ error: "Tranche de son trop lourde (20 Mo maximum)." }, 413, headers);
  const language = form.get("language");

  const body = new FormData();
  body.append("file", file, file.name || "audio.webm");
  body.append("model", MODEL);
  body.append("response_format", "verbose_json");
  body.append("timestamp_granularities[]", "word");
  body.append("timestamp_granularities[]", "segment");
  body.append("temperature", "0");
  if (language === "fr" || language === "en") body.append("language", language);

  let res: Response;
  try {
    res = await fetch(GROQ_URL, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body });
  } catch {
    return json({ error: "Le service de transcription est injoignable." }, 502, headers);
  }
  if (res.status === 429) {
    return json(
      { error: "Quota de transcription atteint pour le moment.", retryAfter: res.headers.get("retry-after") },
      429,
      headers,
    );
  }
  if (!res.ok) {
    console.error("Groq", res.status, (await res.text()).slice(0, 500));
    return json({ error: `Le service de transcription a refusé la demande (${res.status}).` }, 502, headers);
  }

  const data = (await res.json()) as {
    language?: string;
    duration?: number;
    text?: string;
    words?: GroqWord[];
    segments?: GroqSegment[];
  };
  const lastEnd = data.segments?.length ? data.segments[data.segments.length - 1].end : 0;
  await recordUsage(userId, "transcribe", Math.max(0, Math.round(data.duration ?? lastEnd ?? 0)));
  return json(
    {
      language: data.language ?? null,
      duration: data.duration ?? null,
      text: data.text ?? "",
      words: (data.words ?? []).map((w) => ({ word: w.word, start: w.start, end: w.end })),
      segments: (data.segments ?? []).map((s) => ({
        start: s.start,
        end: s.end,
        text: s.text,
        noSpeech: s.no_speech_prob ?? 0,
      })),
    },
    200,
    headers,
  );
});
