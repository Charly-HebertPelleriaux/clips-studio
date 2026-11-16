/**
 * Fonction serveur « analyze » : moteur éditorial des moments forts.
 *
 * Reçoit la transcription horodatée d'une vidéo et des passages présélectionnés par des mesures
 * faites dans le navigateur (débit, silences, questions, chiffres, intensité de la voix).
 * Demande à Gemini, en un seul appel : ce que dit la vidéo, puis pour chaque passage retenu
 * le public visé, les formats éditoriaux adaptés, des sous-notes sur 10, les pénalités,
 * une accroche à l'écran (rédigée, avec la phrase dite sur laquelle elle repose et des émojis),
 * la construction du clip et un niveau de confiance.
 * L'application contrôle les accroches (chiffres, noms, formules creuses) avant de les utiliser.
 * La note finale est recalculée par l'application (mesures + grille) ; une note indicative
 * est aussi renvoyée pour les versions plus anciennes de l'application.
 *
 * Seul le texte transcrit est envoyé (jamais la vidéo ni le son).
 * La clé Gemini reste ici, dans les secrets Supabase (GEMINI_API_KEY).
 *
 * Offres (décidé ici, jamais par l'application) :
 *   - Gratuit et Pro : analyse standard (GEMINI_MODEL, Gemini 3.5 Flash-Lite par défaut) ;
 *   - Ultra : analyse approfondie (GEMINI_DEEP_MODEL, Gemini 3.5 Flash par défaut, avec un niveau
 *     de réflexion GEMINI_DEEP_THINKING, « low » par défaut). Si ce modèle est saturé, l'analyse
 *     standard prend le relais (la réponse l'indique : champ mode).
 * Chaque analyse est RÉSERVÉE avant l'appel (plafond de vidéos du mois et garde-fou sur 24 h,
 * sous verrou dans la base), puis rendue si Gemini échoue.
 * Le modèle se change sans toucher au code avec le secret GEMINI_MODEL. Si ce modèle est saturé
 * (quota atteint, surcharge, panne), un modèle de secours moins cher est essayé une fois
 * (secret GEMINI_FALLBACK_MODEL ; « none » pour s'en passer) : les quotas gratuits de Google
 * sont comptés modèle par modèle. Le niveau de réflexion du modèle peut être imposé avec le
 * secret GEMINI_THINKING (minimal, low, medium, high) ; sans lui, celui du modèle s'applique
 * (« minimal » pour Gemini 3.5 Flash-Lite : le plus rapide et le moins cher).
 */
import { connectedUser, DAILY_ANALYSES, LimitReached, offerOf, planLabel, reserveAnalysis, settleUsage, type Offer } from "../_shared/account.ts";
import { bodyTooLarge, corsHeaders, json, precheck, tooManyForUser } from "../_shared/http.ts";

const MODEL = Deno.env.get("GEMINI_MODEL") ?? "gemini-3.5-flash-lite";
const FALLBACK_SETTING = Deno.env.get("GEMINI_FALLBACK_MODEL") ?? "gemini-3.1-flash-lite";
const FALLBACK_MODEL = FALLBACK_SETTING && FALLBACK_SETTING !== "none" && FALLBACK_SETTING !== MODEL ? FALLBACK_SETTING : null;
const THINKING_SETTING = Deno.env.get("GEMINI_THINKING") ?? "";
const THINKING_LEVELS = ["minimal", "low", "medium", "high"];
const THINKING = THINKING_LEVELS.includes(THINKING_SETTING) ? THINKING_SETTING : null;
/** Analyse approfondie (offre Ultra) : modèle plus puissant, avec un peu de réflexion. */
const DEEP_MODEL = Deno.env.get("GEMINI_DEEP_MODEL") ?? "gemini-3.5-flash";
const DEEP_THINKING_SETTING = Deno.env.get("GEMINI_DEEP_THINKING") ?? "low";
const DEEP_THINKING = THINKING_LEVELS.includes(DEEP_THINKING_SETTING) ? DEEP_THINKING_SETTING : null;
/** Réponses qui justifient d'essayer le modèle de secours (quota, surcharge, panne passagère). */
const RETRY_WITH_FALLBACK = new Set([429, 500, 502, 503, 504]);
const MAX_LINES = 8000;
const MAX_CHARS = 600_000;
/**
 * Texte transcrit accepté par minute de vidéo (débit de parole très rapide : ≈ 250 mots/min) :
 * une transcription sans rapport avec la durée annoncée est refusée (coût de l'IA borné).
 */
const CHARS_PER_MINUTE = 2_500;
/** Corps JSON accepté (transcription de MAX_CHARS caractères + horodatage et candidats). */
const MAX_BODY_BYTES = 4 * 1024 * 1024;
/** Durée d'un passage demandé : bornée (elle est recopiée dans les consignes envoyées à l'IA). */
const MAX_CLIP_SECONDS = 600;
const PER_MINUTE = 6;

interface Line {
  t: number;
  text: string;
}
interface Candidate {
  id: string;
  start: number;
  end: number;
  signals: string;
}
interface Body {
  language: "fr" | "en" | null;
  duration: number;
  lines: Line[];
  minSeconds: number;
  maxSeconds: number;
  count: number;
  /** Passages présélectionnés par mesure (facultatif : absent des anciennes versions de l'application). */
  candidates?: Candidate[];
}

const FORMATS: Record<string, string> = {
  storytelling: "storytelling et narration immersive : une histoire avec un début, une tension et une chute",
  debate: "débat et confrontation : opinion tranchée, désaccord, arguments qui s'opposent",
  reveal: "information et révélation : fait peu connu, chiffre ou information surprenante",
  humor: "humour et spontanéité : réplique drôle, situation inattendue, moment non préparé",
  emotion: "émotion et identification : moment sincère qui touche, dans lequel on se reconnaît",
  analysis: "analyse et décryptage : explication claire d'un sujet complexe",
  question: "question et connivence : interpelle le spectateur, l'invite à se situer ou à réagir",
  testimony: "témoignage et expérience personnelle : vécu raconté à la première personne",
  reaction: "réaction et commentaire : avis à chaud sur un fait, une image ou une actualité",
};
const PENALTIES = ["incomprehensible", "missing_context", "repetitive"];
/** Grille (sur 100) : la qualité audio, mesurée par l'application, est estimée à 7/10 ici. */
const WEIGHTS: Record<string, number> = { formatFit: 25, audience: 20, hook: 15, narrative: 15, originality: 10, trends: 5 };

const STR = { type: "STRING" };
const INT = { type: "INTEGER" };
const SCHEMA = {
  type: "OBJECT",
  properties: {
    video: {
      type: "OBJECT",
      properties: {
        topic: STR,
        summary: STR,
        references: { type: "ARRAY", items: STR },
        recentTopics: { type: "ARRAY", items: STR },
      },
      required: ["topic", "summary", "references", "recentTopics"],
      propertyOrdering: ["topic", "summary", "references", "recentTopics"],
    },
    moments: {
      type: "ARRAY",
      items: {
        type: "OBJECT",
        properties: {
          start: { type: "NUMBER" },
          end: { type: "NUMBER" },
          candidate: STR,
          title: STR,
          audience: {
            type: "OBJECT",
            properties: {
              interests: { type: "ARRAY", items: STR },
              prerequisites: STR,
              motivation: STR,
              connivance: STR,
            },
            required: ["interests", "prerequisites", "motivation", "connivance"],
            propertyOrdering: ["interests", "prerequisites", "motivation", "connivance"],
          },
          formats: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: { id: STR, fit: INT },
              required: ["id", "fit"],
              propertyOrdering: ["id", "fit"],
            },
          },
          scores: {
            type: "OBJECT",
            properties: { formatFit: INT, audience: INT, hook: INT, narrative: INT, originality: INT, trends: INT },
            required: ["formatFit", "audience", "hook", "narrative", "originality", "trends"],
            propertyOrdering: ["formatFit", "audience", "hook", "narrative", "originality", "trends"],
          },
          penalties: { type: "ARRAY", items: STR },
          hookPlan: {
            type: "OBJECT",
            properties: {
              idea: STR,
              angle: STR,
              basis: STR,
              variants: {
                type: "ARRAY",
                items: {
                  type: "OBJECT",
                  properties: { text: STR, emojis: { type: "ARRAY", items: STR } },
                  required: ["text", "emojis"],
                  propertyOrdering: ["text", "emojis"],
                },
              },
            },
            required: ["idea", "angle", "basis", "variants"],
            propertyOrdering: ["idea", "angle", "basis", "variants"],
          },
          progression: STR,
          cuts: {
            type: "ARRAY",
            items: {
              type: "OBJECT",
              properties: { start: { type: "NUMBER" }, end: { type: "NUMBER" }, reason: STR },
              required: ["start", "end", "reason"],
              propertyOrdering: ["start", "end", "reason"],
            },
          },
          justification: STR,
          confidence: STR,
        },
        required: [
          "start", "end", "candidate", "title", "audience", "formats", "scores",
          "penalties", "hookPlan", "progression", "cuts", "justification", "confidence",
        ],
        propertyOrdering: [
          "start", "end", "candidate", "title", "audience", "formats", "scores",
          "penalties", "hookPlan", "progression", "cuts", "justification", "confidence",
        ],
      },
    },
  },
  required: ["video", "moments"],
  propertyOrdering: ["video", "moments"],
};

function instructions(b: Body): string {
  const lang = b.language === "en" ? "anglais" : "français";
  const formats = Object.entries(FORMATS).map(([id, d]) => `  - ${id} : ${d}`).join("\n");
  return `Tu es rédacteur en chef d'une équipe qui monte des formats courts verticaux, d'abord pour TikTok (aussi Reels et Shorts).
Tu reçois la transcription horodatée d'une vidéo longue et, parfois, des passages présélectionnés par des mesures automatiques (débit, silences, questions, chiffres, pics d'intensité de la voix). Ces mesures sont des indices, pas des jugements : tu peux reprendre un candidat, l'ajuster, ou choisir un autre passage.

Priorité absolue : l'authenticité. N'invente jamais de paroles, ne déforme jamais les propos, ne force aucune tendance. Tu ne peux pas prédire la viralité : tes notes sont des estimations argumentées.

1. Comprendre la vidéo (champ video) : sujet (topic), résumé du contexte, des arguments, anecdotes et révélations (summary), références culturelles, personnes, œuvres ou événements cités (references), sujets d'actualité récente évoqués (recentTopics, liste vide s'il n'y en a pas). Uniquement ce qui est dans la transcription.

2. Pour chaque passage retenu :
- Comprendre ce qui s'y dit, l'intention et l'émotion de l'intervenant, la tension, la surprise ou la spontanéité.
- audience : centres d'intérêt du public concerné (interests, 1 à 4), connaissances préalables nécessaires (prerequisites, « aucune » si le passage se suffit), attentes et motivation du spectateur (motivation), ce qui crée la connivence : reconnaissance, complicité, appartenance, curiosité, envie de réagir (connivance). Ne décris jamais d'âge, de genre ni de profil démographique.
- formats : compare les formats de la bibliothèque et garde les 1 à 3 plus adaptés, avec leur adéquation sur 10 (fit). Deux formats proches et forts forment un format hybride. Ne force jamais un format qui ne correspond pas au contenu.
${formats}
- scores (entiers sur 10, sois exigeant : 9 ou 10 seulement pour l'exceptionnel) :
  formatFit = le contenu sert pleinement le meilleur format ; audience = le public peut se reconnaître et réagir ;
  hook = force des premières secondes telles qu'elles sont dites ; narrative = le passage se comprend seul, avec un début, une progression et une fin ;
  originality = point de vue ou information peu commune ; trends = lien naturel avec un sujet qui intéresse largement en ce moment ou durablement (0 à 3 s'il n'y en a pas ; n'invente aucune tendance).
- penalties : uniquement si c'est le cas, parmi incomprehensible (difficile à comprendre), missing_context (nécessite un contexte absent du clip), repetitive (redit la même idée). Liste vide sinon.
- hookPlan : le texte d'accroche affiché à l'écran dès la première seconde du clip. Ce n'est PAS forcément une citation : c'est un hook court et percutant, rédigé pour arrêter le défilement sur TikTok, Reels et Shorts, et donner envie de regarder la suite.
  - idea : en quelques mots, l'idée, l'émotion ou l'information la plus accrocheuse du passage.
  - angle : celui qui sert le mieux ce passage, parmi curiosity (créer un manque : on veut la réponse), surprise (fait inattendu), provocation (seulement si l'intervenant prend lui-même une position tranchée), emotion, information (chiffre, révélation), humor.
  - basis : la phrase du passage sur laquelle repose l'accroche, COPIÉE MOT POUR MOT depuis la transcription (3 à 20 mots). Elle est vérifiée automatiquement : une accroche sans appui réel est rejetée.
  - variants : 3 formulations, de la meilleure à la moins bonne, chacune avec text et emojis :
    1. la meilleure, de 4 à 9 mots (45 caractères au plus) ;
    2. une version très courte, de 2 à 6 mots (28 caractères au plus) ;
    3. un autre angle ou une autre formulation (45 caractères au plus).
  - text : dans la langue de la vidéo et dans son registre (tutoiement, vouvoiement, familier) ; peut reformuler, résumer, poser une question ou annoncer ce qui va se passer, tant que c'est fidèle à ce qui est dit dans le passage. Majuscule en début de phrase seulement (jamais tout en majuscules), sans émoji, sans hashtag, sans guillemets, sans point final.
  - Interdit dans text : inventer ou exagérer un fait, un chiffre, un nom, un résultat ou une promesse absents du passage (tout chiffre et tout nom propre sont vérifiés automatiquement) ; dévoiler la chute ; les formules creuses qui vont sur n'importe quelle vidéo (« Vous n'allez pas y croire », « Regardez jusqu'à la fin », « Incroyable », « Personne n'en parle », « Partie 1 »…).
    Exemple, passage où une boulangère raconte qu'une cliente l'a encouragée le jour où personne n'est venu : mauvais « Vous n'allez pas croire cette histoire » (creux) ou « Elle a gagné 1 million » (inventé) ; bons « Personne n'est venu le premier jour », « Ce qu'une cliente m'a dit ce soir-là ».
  - emojis : 0 à 2 émojis qui renforcent le sens ou l'émotion et respectent les codes des réseaux (ex. 😳 surprise, 😂 humour, 🤯 révélation, 👀 curiosité, 💸 argent, ❤️ émotion, 🔥 tension). Jamais le même émoji deux fois. Aucun émoji si le sujet est grave (deuil, maladie, violence, accident, drame) ou si aucun ne renforce le message.
- Construction : start au début de la première phrase utile (pas d'introduction inutile, pas de salutation, pas de mot de liaison qui suppose ce qui précède) ; end à la fin d'une phrase qui conclut naturellement (pas de conclusion artificielle). progression : la progression en quelques mots (ex. « question → anecdote → chute »). cuts : passages à retirer à l'intérieur (longue hésitation, digression, répétition), avec start, end et raison ; liste vide sinon.
- justification : une ou deux phrases qui distinguent ce qui est observé dans la transcription de ce qui est estimé.
- confidence : low, medium ou high (transcription ambiguë ou contexte incertain → low).
- candidate : identifiant du candidat repris (ex. « c3 »), ou chaîne vide.

Règles :
- Chaque passage dure entre ${b.minSeconds} et ${b.maxSeconds} secondes ; start et end sont en secondes, au début et à la fin de phrases de la transcription.
- Aucun chevauchement entre passages.
- Au plus ${b.count} passages, du meilleur au moins bon. Moins s'il n'y a pas assez de bons passages : ne retiens jamais un passage faible pour atteindre ce nombre.
- Lis la transcription EN ENTIER, du début à la fin : un bon passage peut se trouver n'importe où, y compris au milieu ou à la fin d'une vidéo longue. Les passages présélectionnés couvrent toute la durée.
- À éviter : introductions, remerciements, publicités, passages qui n'ont de sens qu'avec le reste de la vidéo.
- title : 3 à 8 mots. Rédige title, video, audience, progression, cuts et justification en ${lang}. hookPlan.idea en ${lang} ; hookPlan.basis et hookPlan.variants restent dans la langue de la vidéo.`;
}

const clamp10 = (v: unknown) => Math.min(10, Math.max(0, Math.round(Number(v) || 0)));

/** Note indicative (les versions récentes de l'application la recalculent avec les mesures). */
function indicativeScore(m: Record<string, unknown>): number {
  const scores = (m.scores ?? {}) as Record<string, unknown>;
  let total = 7; // qualité audio : 7/10 × 10
  for (const [k, w] of Object.entries(WEIGHTS)) total += (clamp10(scores[k]) / 10) * w;
  const penalties = Array.isArray(m.penalties) ? m.penalties.filter((p) => PENALTIES.includes(String(p))).length : 0;
  return Math.max(0, Math.round(total - penalties * 10));
}

function validBody(v: unknown): v is Body {
  const b = v as Body;
  return (
    !!b &&
    (b.language === null || b.language === undefined || b.language === "fr" || b.language === "en") &&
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
    b.maxSeconds <= MAX_CLIP_SECONDS &&
    Number.isInteger(b.count) &&
    b.count >= 1 &&
    b.count <= 20 &&
    (b.candidates === undefined ||
      (Array.isArray(b.candidates) &&
        b.candidates.length <= 40 &&
        b.candidates.every(
          (c) =>
            typeof c?.id === "string" &&
            c.id.length <= 8 &&
            Number.isFinite(c.start) &&
            Number.isFinite(c.end) &&
            typeof c.signals === "string" &&
            c.signals.length <= 300,
        )))
  );
}

Deno.serve(async (req) => {
  const headers = corsHeaders(req.headers.get("Origin"));
  const tooMany = "Trop d'analyses en peu de temps. Réessayez dans une minute.";
  const refused = precheck(req, headers, { maxPerMinute: PER_MINUTE, tooManyMessage: tooMany });
  if (refused) return refused;
  if (bodyTooLarge(req, MAX_BODY_BYTES)) return json({ error: "Transcription trop longue." }, 413, headers);

  // Réservé aux comptes ; le nombre de moments proposés dépend de l'offre.
  const userId = await connectedUser(req);
  if (!userId) return json({ error: "Connectez-vous pour utiliser l'analyse.", code: "auth" }, 401, headers);
  if (tooManyForUser(userId, PER_MINUTE)) return json({ error: tooMany }, 429, headers);
  let offer: Offer;
  try {
    offer = await offerOf(userId);
  } catch (e) {
    console.error(e);
    return json({ error: "Le service de comptes ne répond pas. Réessayez dans un instant." }, 503, headers);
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
        error: `Vidéo trop longue pour l'offre ${planLabel(offer.plan)} : ${formatMinutes(offer.maxVideoMinutes)} au maximum pour l'IA.`,
        code: "video-too-long",
      },
      403,
      headers,
    );
  }
  // Nombre de moments : celui demandé par l'application (selon la durée de la vidéo), plafonné
  // par l'offre. L'IA en propose moins s'il n'y a pas assez de bons passages.
  body.count = Math.max(1, Math.min(body.count, offer.momentsPerAnalysis));
  const transcript = body.lines.map((l) => `[${l.t.toFixed(1)}] ${l.text}`).join("\n");
  if (transcript.length > Math.min(MAX_CHARS, 5_000 + (body.duration / 60) * CHARS_PER_MINUTE)) {
    return json({ error: "Transcription trop longue pour la durée de la vidéo." }, 413, headers);
  }
  const candidatesText = body.candidates?.length
    ? `Passages présélectionnés par mesure (indices) :\n${body.candidates
        .map((c) => `[${c.id}] ${c.start.toFixed(1)}–${c.end.toFixed(1)} s · ${c.signals}`)
        .join("\n")}\n\n`
    : "";

  // Analyse réservée maintenant (plafond du mois et garde-fou sur 24 h), rendue si Gemini échoue.
  let reservation: number;
  try {
    reservation = await reserveAnalysis(userId);
  } catch (e) {
    if (e instanceof LimitReached && e.code === "analyses") {
      return json(
        {
          error: `Vous avez analysé ${offer.analysesPerMonth} vidéos ce mois-ci, le maximum de l'offre ${planLabel(offer.plan)}. Le compteur revient à zéro le 1er du mois.`,
          code: "analyses",
        },
        402,
        headers,
      );
    }
    if (e instanceof LimitReached) {
      return json(
        { error: `Limite atteinte : ${DAILY_ANALYSES} analyses sur les dernières 24 h. Réessayez plus tard.`, code: "daily-limit" },
        429,
        headers,
      );
    }
    console.error(e);
    return json({ error: "Le service de comptes ne répond pas. Réessayez dans un instant." }, 503, headers);
  }
  const refund = async (response: Response) => {
    await settleUsage(reservation, userId, null);
    return response;
  };

  const contents = [
    {
      role: "user",
      parts: [{ text: `Durée totale : ${body.duration.toFixed(1)} s.\n\n${candidatesText}Transcription :\n${transcript}` }],
    },
  ];
  const request = (thinking: string | null) =>
    JSON.stringify({
      systemInstruction: { parts: [{ text: instructions(body) }] },
      contents,
      // Jusqu'à 10 passages détaillés : réponse longue, à ne pas tronquer (JSON illisible sinon).
      generationConfig: {
        responseMimeType: "application/json",
        responseSchema: SCHEMA,
        maxOutputTokens: 32768,
        ...(thinking ? { thinkingConfig: { thinkingLevel: thinking } } : {}),
      },
    });
  const ask = async (model: string, thinking: string | null): Promise<Response | null> => {
    try {
      return await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: request(thinking),
      });
    } catch {
      return null;
    }
  };

  // Analyse approfondie (Ultra) : modèle puissant, puis l'analyse standard en secours.
  // Analyse standard : modèle standard, puis le modèle de secours.
  const deep = offer.deepAnalysis && DEEP_MODEL !== MODEL;
  const chain: { model: string; thinking: string | null }[] = deep
    ? [{ model: DEEP_MODEL, thinking: DEEP_THINKING }, { model: MODEL, thinking: THINKING }]
    : [{ model: MODEL, thinking: THINKING }, ...(FALLBACK_MODEL ? [{ model: FALLBACK_MODEL, thinking: THINKING }] : [])];

  let model = chain[0].model;
  let res = await ask(model, chain[0].thinking);
  if (chain[1] && (!res || RETRY_WITH_FALLBACK.has(res.status))) {
    // Modèle principal saturé ou injoignable : un essai avec le suivant. S'il échoue aussi,
    // c'est la réponse du modèle principal qui est rapportée.
    if (res) console.warn("Gemini", model, res.status, "→", chain[1].model);
    const second = await ask(chain[1].model, chain[1].thinking);
    if (second?.ok) {
      await res?.body?.cancel();
      res = second;
      model = chain[1].model;
    } else {
      if (second) console.error("Gemini (secours)", chain[1].model, second.status, (await second.text()).slice(0, 300));
    }
  }
  if (!res) return refund(json({ error: "Le service d'analyse est injoignable." }, 502, headers));
  if (res.status === 429) {
    return refund(json({ error: "Quota d'analyse atteint pour le moment. Réessayez plus tard." }, 429, headers));
  }
  if (!res.ok) {
    console.error("Gemini", model, res.status, (await res.text()).slice(0, 500));
    return refund(json({ error: `Le service d'analyse a refusé la demande (${res.status}).` }, 502, headers));
  }

  const data = (await res.json().catch(() => ({}))) as {
    candidates?: { content?: { parts?: { text?: string }[] }; finishReason?: string }[];
  };
  const text = data.candidates?.[0]?.content?.parts?.map((p) => p.text ?? "").join("") ?? "";
  try {
    const parsed = JSON.parse(text) as { moments?: unknown[]; video?: unknown };
    const moments = (Array.isArray(parsed.moments) ? parsed.moments : []).map((raw) => {
      const m = (raw ?? {}) as Record<string, unknown>;
      // Champs des anciennes versions de l'application : note indicative, raison et accroche
      // citée mot pour mot (la phrase d'appui de l'accroche rédigée).
      const plan = (m.hookPlan ?? {}) as Record<string, unknown>;
      return {
        ...m,
        score: indicativeScore(m),
        reason: typeof m.justification === "string" ? m.justification : "",
        hook: typeof plan.basis === "string" ? plan.basis : "",
      };
    });
    const mode = deep && model === DEEP_MODEL ? "deep" : "standard";
    return json({ model, mode, video: parsed.video ?? null, moments }, 200, headers);
  } catch {
    console.error("Réponse Gemini illisible", model, data.candidates?.[0]?.finishReason, text.slice(0, 300));
    return refund(json({ error: "La réponse du service d'analyse est illisible. Réessayez." }, 502, headers));
  }
});

/** « 3 h 30 », « 10 h » ou « 45 min ». */
function formatMinutes(minutes: number): string {
  if (minutes < 60) return `${minutes} min`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m ? `${h} h ${String(m).padStart(2, "0")}` : `${h} h`;
}
