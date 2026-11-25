/**
 * Appel commun à Gemini (supabase/functions/_shared/gemini.ts) : modèle de secours seulement
 * quand le premier est injoignable ou saturé, et jamais d'appel une fois l'heure limite passée.
 */
import { test } from "node:test";
import assert from "node:assert/strict";
import { askGemini } from "../supabase/functions/_shared/gemini";

const steps = [
  { model: "principal", body: "{}" },
  { model: "secours", body: "{}" },
];

/** Remplace fetch : chaque appel reçoit la réponse suivante de la liste (Error = injoignable). */
function mockFetch(answers: (number | Error)[]) {
  const calls: string[] = [];
  globalThis.fetch = (async (url: string | URL) => {
    calls.push(String(url).match(/models\/(\w+):/)![1]);
    const a = answers.shift();
    if (a instanceof Error) throw a;
    return new Response("{}", { status: a });
  }) as typeof fetch;
  return calls;
}
const later = () => Date.now() + 60_000;

test("Gemini : le premier modèle répond, pas de secours", async () => {
  const calls = mockFetch([200]);
  const r = await askGemini("k", steps, later());
  assert.equal(r.model, "principal");
  assert.equal(r.res?.status, 200);
  assert.deepEqual(calls, ["principal"]);
});

test("Gemini : saturé ou injoignable → modèle de secours", async () => {
  mockFetch([503, 200]);
  assert.equal((await askGemini("k", steps, later())).model, "secours");
  mockFetch([new Error("abandon"), 200]);
  assert.equal((await askGemini("k", steps, later())).model, "secours");
});

test("Gemini : demande refusée (400) → pas de secours ; secours en échec → réponse du premier", async () => {
  const calls = mockFetch([400]);
  const r = await askGemini("k", steps, later());
  assert.equal(r.res?.status, 400);
  assert.deepEqual(calls, ["principal"]);
  mockFetch([429, 500]);
  const both = await askGemini("k", steps, later());
  assert.equal(both.model, "principal");
  assert.equal(both.res?.status, 429);
});

test("Gemini : heure limite passée → aucun appel, réponse vide (la fonction rend la réservation)", async () => {
  const calls = mockFetch([200]);
  const r = await askGemini("k", steps, Date.now() + 1_000);
  assert.equal(r.res, null);
  assert.deepEqual(calls, []);
});
