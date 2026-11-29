/**
 * Fonction serveur « transcribe » : reçoit une tranche de son (≈ 10 min) et la fait
 * transcrire par Groq, avec l'instant de chaque mot.
 *
 * Le modèle dépend de l'offre, décidé ici (jamais par l'application) :
 *   - Gratuit et Pro : Whisper Large v3 Turbo (0,04 $ par heure de son) ;
 *   - Ultra : transcription haute précision, Whisper Large v3 (0,111 $ par heure de son).
 * Secrets facultatifs : GROQ_MODEL et GROQ_HQ_MODEL pour changer de modèle sans toucher au code.
 *
 * Les minutes d'IA sont RÉSERVÉES avant l'appel à Groq (sous verrou dans la base), puis ajustées
 * à la durée réelle renvoyée par Groq, ou rendues si Groq échoue.
 *
 * La clé Groq reste ici, dans les secrets Supabase (GROQ_API_KEY) : jamais dans le site.
 * Groq ne conserve pas le son par défaut ; cette fonction ne l'enregistre nulle part.
 */
import { connectedUser, LimitReached, offerOf, planLabel, reserveTranscription, settleUsage, type Offer } from "../_shared/account.ts";
import { bodyTooLarge, corsHeaders, json, precheck, tooManyForUser } from "../_shared/http.ts";

const GROQ_URL = "https://api.groq.com/openai/v1/audio/transcriptions";
const MODEL = Deno.env.get("GROQ_MODEL") ?? "whisper-large-v3-turbo";
const HQ_MODEL = Deno.env.get("GROQ_HQ_MODEL") ?? "whisper-large-v3";
/** Plus longue tranche envoyée par l'application : 10 min + 2 s de chevauchement + reste < 30 s. */
const MAX_CHUNK_SECONDS = 700;
/**
 * Débit maximal du son envoyé par l'application (AAC 32 kbit/s ≈ 4 000 octets/s ; Opus 24 kbit/s
 * ≈ 3 000). Sert à estimer la durée d'une tranche d'après son poids : une tranche annoncée plus
 * courte qu'elle n'est réellement est réservée à sa durée estimée.
 */
const MAX_BYTES_PER_SECOND = 4000;
const MAX_BYTES = MAX_CHUNK_SECONDS * MAX_BYTES_PER_SECOND + 256 * 1024;
/** Corps complet accepté : la tranche de son + les champs du formulaire. */
const MAX_BODY_BYTES = MAX_BYTES + 64 * 1024;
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
    return json({ error: "Tranche de son trop lourde." }, 413, headers);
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
  if (file.size > MAX_BYTES) return json({ error: "Tranche de son trop lourde." }, 413, headers);
  const language = form.get("language");

  // Durée de la vidéo et de cette tranche, annoncées par l'application. La tranche est réservée à
  // sa durée annoncée ou, si c'est plus, à celle qu'indique son poids (10 s au moins : minimum
  // facturé par Groq). La réservation est ajustée ensuite à la durée réelle mesurée par Groq.
  const videoSeconds = Math.max(0, Number(form.get("videoSeconds")) || 0);
  const announced = Math.max(0, Number(form.get("chunkSeconds")) || 0);
  const estimated = Math.max(10, announced, file.size / MAX_BYTES_PER_SECOND);
  if (estimated > MAX_CHUNK_SECONDS) {
    return json({ error: "Tranche de son trop longue." }, 413, headers);
  }
  const label = planLabel(offer.plan);
  if (videoSeconds > offer.maxVideoMinutes * 60 + 1) {
    return json(
      {
        error: `Vidéo trop longue pour l'offre ${planLabel(offer.plan)} : ${formatMinutes(offer.maxVideoMinutes)} au maximum pour l'IA.`,
        code: "video-too-long",
      },
      403,
      headers,
    );
  }
  let reservation: number;
  try {
    reservation = await reserveTranscription(userId, Math.ceil(estimated));
  } catch (e) {
    if (e instanceof LimitReached) {
      return json(
        {
          error: `Minutes d'IA épuisées pour ce mois-ci (${formatMinutes(offer.monthlyMinutes)} avec l'offre ${label}). Elles reviennent le 1er du mois.`,
          code: "credits",
        },
        402,
        headers,
      );
    }
    console.error(e);
    return json({ error: "Le service de comptes ne répond pas. Réessayez dans un instant." }, 503, headers);
  }
  /** Rend la réservation (Groq n'a rien transcrit) puis renvoie la réponse d'erreur. */
  const refund = async (response: Response) => {
    await settleUsage(reservation, userId, null);
    return response;
  };
  // Fin de la tranche précédente (contexte pour Whisper) : texte seul, raccourci (≈ 100 jetons sur 224 permis).
  const rawPrompt = form.get("prompt");
  const prompt = typeof rawPrompt === "string" ? rawPrompt.replace(/[\u0000-\u001F]/g, " ").replace(/\s+/g, " ").trim().slice(-400) : "";

  const request = (model: string) => {
    const body = new FormData();
    body.append("file", file, file.name || "audio.webm");
    body.append("model", model);
    body.append("response_format", "verbose_json");
    body.append("timestamp_granularities[]", "word");
    body.append("timestamp_granularities[]", "segment");
    body.append("temperature", "0");
    if (language === "fr" || language === "en") body.append("language", language);
    if (prompt) body.append("prompt", prompt);
    // 120 s en tout, sous les 150 s de Supabase : la réservation est rendue même si Groq ne répond pas.
    return fetch(GROQ_URL, { method: "POST", headers: { Authorization: `Bearer ${key}` }, body, signal: AbortSignal.timeout(Math.max(1, deadline - Date.now())) });
  };
  const deadline = Date.now() + 120_000;

  let model = offer.hqTranscription ? HQ_MODEL : MODEL;
  let res: Response;
  try {
    res = await request(model);
    // Quota par modèle chez Groq : l'autre Whisper prend le relais plutôt que de faire attendre.
    if (res.status === 429) {
      const other = model === HQ_MODEL ? MODEL : HQ_MODEL;
      const retry = await request(other);
      if (retry.status !== 429) [res, model] = [retry, other];
    }
  } catch {
    return refund(json({ error: "Le service de transcription est injoignable." }, 502, headers));
  }
  if (res.status === 429) {
    return refund(json(
      { error: "Quota de transcription atteint pour le moment.", retryAfter: res.headers.get("retry-after") },
      429,
      headers,
    ));
  }
  if (!res.ok) {
    console.error("Groq", model, res.status, (await res.text().catch(() => "")).slice(0, 500));
    return refund(json({ error: `Le service de transcription a refusé la demande (${res.status}).` }, 502, headers));
  }

  const data = (await res.json().catch(() => null)) as {
    language?: string;
    duration?: number;
    text?: string;
    words?: GroqWord[];
    segments?: GroqSegment[];
  } | null;
  if (!data) {
    return refund(json({ error: "La réponse du service de transcription est illisible. Réessayez." }, 502, headers));
  }
  const lastEnd = data.segments?.length ? data.segments[data.segments.length - 1].end : 0;
  // Consommation réelle : la durée mesurée par Groq (même si elle dépasse la durée annoncée).
  const measured = Number(data.duration ?? lastEnd ?? 0);
  await settleUsage(reservation, userId, Number.isFinite(measured) && measured > 0 ? Math.round(measured) : Math.ceil(estimated));
  return json(
    {
      language: data.language ?? null,
      duration: data.duration ?? null,
      quality: model === HQ_MODEL ? "hq" : "standard",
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

/** « 3 h 30 », « 10 h » ou « 45 min ». */
function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}
