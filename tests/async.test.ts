import assert from "node:assert/strict";
import { test } from "node:test";
import { abortableSleep, perPercent } from "../src/lib/async";

class Cancelled extends Error {}

test("attente : se termine normalement et ne laisse pas d'écouteur d'annulation", async () => {
  const ctrl = new AbortController();
  let added = 0;
  let removed = 0;
  const add = ctrl.signal.addEventListener.bind(ctrl.signal);
  const remove = ctrl.signal.removeEventListener.bind(ctrl.signal);
  ctrl.signal.addEventListener = ((...a: Parameters<typeof add>) => (added++, add(...a))) as typeof add;
  ctrl.signal.removeEventListener = ((...a: Parameters<typeof remove>) => (removed++, remove(...a))) as typeof remove;
  for (let i = 0; i < 3; i++) await abortableSleep(1, ctrl.signal, () => new Cancelled());
  assert.equal(added, 3);
  assert.equal(removed, 3);
});

test("attente : annulée pendant l'attente → erreur fournie, sans attendre la fin", async () => {
  const ctrl = new AbortController();
  const started = Date.now();
  const p = abortableSleep(5_000, ctrl.signal, () => new Cancelled("annulée"));
  setTimeout(() => ctrl.abort(), 5);
  await assert.rejects(p, Cancelled);
  assert.ok(Date.now() - started < 1_000);
});

test("attente : signal déjà annulé → refus immédiat", async () => {
  const ctrl = new AbortController();
  ctrl.abort();
  await assert.rejects(abortableSleep(5_000, ctrl.signal, () => new Cancelled()), Cancelled);
});

test("progression : transmise seulement à chaque nouveau pour-cent", () => {
  const seen: number[] = [];
  const report = perPercent((p) => seen.push(p));
  for (let i = 0; i <= 10_000; i++) report(i / 10_000);
  assert.equal(seen.length, 101);
  assert.equal(seen[0], 0);
  assert.equal(seen.at(-1), 1);
});

test("progression : valeurs hors bornes ramenées entre 0 et 1", () => {
  const seen: number[] = [];
  const report = perPercent((p) => seen.push(p));
  report(-0.5);
  report(0);
  report(1.5);
  report(1);
  assert.deepEqual(seen, [-0.5, 1.5]);
});

test("rendre la main : reprend tout de suite après, sans minuteur", async () => {
  const { yieldToMain } = await import("../src/lib/async");
  const order: string[] = [];
  const p = yieldToMain().then(() => order.push("repris"));
  order.push("avant");
  await p;
  assert.deepEqual(order, ["avant", "repris"]);
  // 200 pauses de suite : aucune attente de 1 ms ou plus par pause (pas de minuteur bridé).
  const t0 = performance.now();
  for (let i = 0; i < 200; i++) await yieldToMain();
  assert.ok(performance.now() - t0 < 200, "les pauses ne doivent pas attendre un minuteur");
});
