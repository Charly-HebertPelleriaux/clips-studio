/**
 * Appel à Gemini commun aux fonctions analyze, search, broll et vision : un modèle principal, puis
 * un modèle de secours si le premier est injoignable ou saturé.
 *
 * Supabase arrête une fonction au bout de 150 s, sans lui laisser le temps de rendre la réservation
 * du quota. Tout appel (lecture de la réponse comprise) s'arrête donc à une heure limite fixée au
 * début de la demande : la fonction garde le temps de répondre et de rendre la réservation.
 */

/** Réponses qui justifient d'essayer le modèle suivant (quota, surcharge, panne passagère). */
const RETRY_WITH_NEXT = new Set([429, 500, 502, 503, 504]);
/** Temps laissé à Gemini depuis l'arrivée de la demande (limite de Supabase : 150 s). */
export const GEMINI_BUDGET_MS = 130_000;
/** En dessous, un modèle de secours n'a plus le temps de répondre : on ne l'essaie pas. */
const MIN_ATTEMPT_MS = 5_000;
/** Temps gardé pour le modèle suivant : un modèle saturé qui ne répond pas n'épuise pas tout le budget. */
const NEXT_RESERVE_MS = 45_000;

export interface GeminiStep {
  model: string;
  /** Corps JSON de la requête (generateContent). */
  body: string;
}

/**
 * Essaie chaque étape dans l'ordre tant que la précédente échoue (injoignable ou statut de
 * RETRY_WITH_NEXT). Renvoie la première réponse réussie ; sinon celle du premier modèle (null s'il
 * était injoignable), avec son modèle. `maxAttemptMs` borne aussi chaque essai pris à part.
 */
export async function askGemini(
  key: string,
  steps: GeminiStep[],
  deadline: number,
  options: { label?: string; maxAttemptMs?: number } = {},
): Promise<{ res: Response | null; model: string }> {
  const label = options.label ?? "Gemini";
  const attempt = async (step: GeminiStep): Promise<Response | null> => {
    const reserve = step === steps[steps.length - 1] ? 0 : NEXT_RESERVE_MS;
    const left = Math.min(deadline - Date.now() - reserve, options.maxAttemptMs ?? Infinity);
    if (left < MIN_ATTEMPT_MS) return null;
    try {
      return await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${step.model}:generateContent`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "x-goog-api-key": key },
        body: step.body,
        // Le même signal coupe aussi la lecture de la réponse (res.json()) si l'heure limite passe.
        signal: AbortSignal.timeout(left),
      });
    } catch (e) {
      console.warn(label, step.model, "sans réponse", Math.round(left / 1000), "s", e instanceof Error ? e.name : "");
      return null;
    }
  };

  const first = await attempt(steps[0]);
  if (first?.ok || (first && !RETRY_WITH_NEXT.has(first.status))) return { res: first, model: steps[0].model };
  for (const step of steps.slice(1)) {
    if (first) console.warn(label, steps[0].model, first.status, "→", step.model);
    const next = await attempt(step);
    if (next?.ok) {
      await first?.body?.cancel();
      return { res: next, model: step.model };
    }
    if (next) console.error(`${label} (secours)`, step.model, next.status, (await next.text()).slice(0, 300));
  }
  return { res: first, model: steps[0].model };
}
