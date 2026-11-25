import { test } from "node:test";
import assert from "node:assert/strict";
import { EMPTY_HISTORY, recordEdit, travel } from "../src/lib/clip-history";
import { SHORTCUTS } from "../src/lib/shortcuts";
import type { Clip } from "../src/lib/edit-plan";

const clip = (start: number, end: number, id = "a") => ({ id, start, end }) as Clip;

test("annuler puis rétablir une modification", () => {
  const v1 = clip(0, 10);
  const v2 = clip(0, 12);
  const h = recordEdit(EMPTY_HISTORY, v1, 1000);
  const back = travel(h, [v2], "undo")!;
  assert.equal(back.clip, v1);
  assert.equal(travel(back.history, [v1], "undo"), null); // plus rien à annuler
  const again = travel(back.history, [v1], "redo")!;
  assert.equal(again.clip, v2);
  assert.equal(travel(again.history, [v2], "redo"), null);
});

test("une rafale de modifications = une étape ; une nouvelle modification efface le rétablir", () => {
  let h = recordEdit(EMPTY_HISTORY, clip(0, 10), 1000);
  h = recordEdit(h, clip(0, 11), 1500);
  h = recordEdit(h, clip(0, 12), 2000);
  assert.equal(h.past.length, 1);
  h = recordEdit(h, clip(0, 13), 5000);
  assert.equal(h.past.length, 2);
  const back = travel(h, [clip(0, 14)], "undo")!;
  assert.equal(recordEdit(back.history, clip(0, 13), 6000).future.length, 0);
});

test("annuler ne crée jamais de chevauchement", () => {
  const h = recordEdit(EMPTY_HISTORY, clip(0, 10), 1000);
  assert.equal(travel(h, [clip(0, 5), clip(6, 9, "b")], "undo"), null);
});

test("Ctrl+Z et Ctrl+Maj+Z", () => {
  const k = (key: string, o: Partial<Record<"ctrlKey" | "metaKey" | "shiftKey", boolean>>) => ({ key, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, ...o });
  assert.ok(SHORTCUTS.undo.match(k("z", { ctrlKey: true }), false));
  assert.ok(!SHORTCUTS.undo.match(k("Z", { ctrlKey: true, shiftKey: true }), false));
  assert.ok(SHORTCUTS.redo.match(k("Z", { ctrlKey: true, shiftKey: true }), false));
  assert.ok(SHORTCUTS.redo.match(k("z", { metaKey: true, shiftKey: true }), true));
  assert.ok(!SHORTCUTS.redo.match(k("z", { ctrlKey: true }), false));
});
