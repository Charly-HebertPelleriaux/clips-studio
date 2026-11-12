import assert from "node:assert/strict";
import { test } from "node:test";
import { allowedHere, formatShortcut, SHORTCUTS, withShortcut, type KeyInput } from "../src/lib/shortcuts";

const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

test("Ctrl+Entrée sous Windows, ⌘+Entrée sous macOS, jamais l'inverse", () => {
  const ctrlEnter = key("Enter", { ctrlKey: true });
  const cmdEnter = key("Enter", { metaKey: true });
  assert.ok(SHORTCUTS.exportClip.match(ctrlEnter, false));
  assert.ok(!SHORTCUTS.exportClip.match(cmdEnter, false));
  assert.ok(SHORTCUTS.exportClip.match(cmdEnter, true));
  assert.ok(!SHORTCUTS.exportClip.match(ctrlEnter, true)); // Ctrl+Entrée sur Mac : rien
  assert.ok(!SHORTCUTS.exportClip.match(key("Enter"), false)); // Entrée seule : comportement normal
  assert.ok(!SHORTCUTS.exportClip.match(key("Enter", { ctrlKey: true, shiftKey: true }), false));
});

test("les raccourcis du navigateur ne sont jamais pris (Alt+flèche, ⌘+flèche…)", () => {
  assert.ok(!SHORTCUTS.seekBack.match(key("ArrowLeft", { altKey: true }), false)); // page précédente
  assert.ok(!SHORTCUTS.seekBack.match(key("ArrowLeft", { metaKey: true }), true));
  assert.ok(SHORTCUTS.seekBack.match(key("ArrowLeft", { shiftKey: true }), false)); // Maj = 5 s
  assert.ok(!SHORTCUTS.playPause.match(key(" ", { shiftKey: true }), false));
});

test("« / » fonctionne aussi sur un clavier AZERTY (Maj + :)", () => {
  assert.ok(SHORTCUTS.focusImport.match(key("/", { shiftKey: true }), false));
  assert.ok(!SHORTCUTS.focusImport.match(key("/", { ctrlKey: true }), false));
});

test("pendant la frappe, seuls Ctrl/⌘+Entrée et Échap restent actifs", () => {
  for (const id of ["playPause", "seekBack", "seekForward", "focusImport"] as const) {
    assert.ok(!allowedHere(id, "editable", key("x")), id);
  }
  assert.ok(allowedHere("exportClip", "editable", key("Enter")));
  assert.ok(allowedHere("leaveField", "editable", key("Escape")));
  assert.ok(!allowedHere("leaveField", "page", key("Escape"))); // Échap hors champ : comportement normal
});

test("sur un bouton ou un curseur, Espace et les flèches gardent leur rôle normal", () => {
  assert.ok(!allowedHere("playPause", "control", key(" ")));
  assert.ok(!allowedHere("seekForward", "control", key("ArrowRight")));
  assert.ok(allowedHere("exportClip", "control", key("Enter", { ctrlKey: true })), "après un clic : export");
  assert.ok(allowedHere("playPause", "page", key(" ")));
});

test("touche maintenue : seules les flèches se répètent", () => {
  assert.ok(allowedHere("seekForward", "page", key("ArrowRight", { repeat: true })));
  assert.ok(!allowedHere("exportClip", "page", key("Enter", { ctrlKey: true, repeat: true })));
  assert.ok(!allowedHere("playPause", "page", key(" ", { repeat: true })));
});

test("notation adaptée au système dans les infobulles", () => {
  assert.equal(formatShortcut("exportClip", false), "Ctrl+Entrée");
  assert.equal(formatShortcut("exportClip", true), "⌘ Entrée");
  assert.equal(withShortcut("Exporter le clip", "exportClip", false), "Exporter le clip (Ctrl+Entrée)");
  assert.equal(withShortcut("Lecture", "playPause", true), "Lecture (Espace)");
});
