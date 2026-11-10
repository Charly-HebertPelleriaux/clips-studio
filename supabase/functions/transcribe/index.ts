/**
 * Fonction serveur « transcribe » : reçoit une tranche de son (≤ 20 Mo) et la fait
 * transcrire par Groq (Whisper large v3 turbo), avec l'instant de chaque mot.
 *
 * La clé Groq reste ici, dans les secrets Supabase (GROQ_API_KEY) : jamais dans le site.
 * Groq ne conserve pas le son par défaut ; cette fonction ne l'enregistre nulle part.
 */
import { connectedUser, offerOf, planLabel, recordUsage, type Offer } from "../_shared/account.ts";
import { bodyTooLarge, corsHeaders, json, precheck, tooManyForUser } from "../_shared/http.ts";

const GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const MODEL = "whisper-large-v3-turbo";
const MAX_BYTES = 20 * 1024 * 1024;
/** Corps complet accepté : la tranche de son + les champs du formulaire. */
const MAX_BODY_BYTES = MAX_BYTES + 1024 * 1024;
const PER_MINUTE = 30;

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
  const headers = corsHeaders(req.headers.get("Origin"));
  const tooMany = "Trop de demandes en peu de temps. Réessayez dans une minute.";
  const refused = precheck(req, headers, { maxPerMinute: PER_MINUTE, tooManyMessage: tooMany });
  if (refused) return refused;
  if (bodyTooLarge(req, MAX_BODY_BYTES)) {
    return json({ error: "Tranche de son trop lourde (20 Mo maximum)." }, 413, headers);
  }

  // Réservé aux comptes, dans la limite des crédits du mois.
  const userId = await connectedUser(req);
  if (!userId) {
    return json({ error: "Connectez-vous pour utiliser la transcription.", code: "auth" }, 401, headers);
  }
  if (tooManyForUser(userId, PER_MINUTE)) return json({ error: tooMany }, 429, headers);
  let offer: Offer;
  try {
    offer = await offerOf(userId);
  } catch (e) {
    console.error(e);
    return json({ error: "Le service de comptes ne répond pas. Réessayez dans un instant." }, 503, headers);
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

  // Durée de la vidéo et de cette tranche, annoncées par l'application (vérifiées à nouveau à la fin).
  const videoSeconds = Math.max(0, Number(form.get("videoSeconds")) || 0);
  const chunkSeconds = Math.min(700, Math.max(0, Number(form.get("chunkSeconds")) || 0));
  const label = planLabel(offer.plan);
  if (videoSeconds > offer.maxVideoMinutes * 60 + 1) {
    return json(
      {
        error: `Vidéo trop longue pour l'offre ${label} : ${offer.maxVideoMinutes} min au maximum pour l'IA.`,
        code: "video-too-long",
      },
      403,
      headers,
    );
  }
  const remaining = offer.monthlyMinutes * 60 - offer.usedSeconds;
  if (remaining <= 0 || chunkSeconds > remaining + 30) {
    return json(
      {
        error: `Crédits d'IA épuisés pour ce mois-ci (${offer.monthlyMinutes} min avec l'offre ${label}). Ils reviennent le 1er du mois.`,
        code: "credits",
      },
      402,
      headers,
    );
  }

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
