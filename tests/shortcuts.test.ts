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
  assert.ok(SHORTCUTS.addClip.match(ctrlEnter, false));
  assert.ok(!SHORTCUTS.addClip.match(cmdEnter, false));
  assert.ok(SHORTCUTS.addClip.match(cmdEnter, true));
  assert.ok(!SHORTCUTS.addClip.match(ctrlEnter, true)); // Ctrl+Entrée sur Mac : rien
  assert.ok(!SHORTCUTS.addClip.match(key("Enter"), false)); // Entrée seule : comportement normal
  assert.ok(!SHORTCUTS.addClip.match(key("Enter", { ctrlKey: true, shiftKey: true }), false));
});

test("les raccourcis du navigateur ne sont jamais pris (Ctrl+O, Ctrl+I, Alt+flèche…)", () => {
  assert.ok(SHORTCUTS.markEnd.match(key("o"), false));
  assert.ok(SHORTCUTS.markEnd.match(key("O"), false)); // Verr. Maj
  assert.ok(!SHORTCUTS.markEnd.match(key("o", { ctrlKey: true }), false)); // ouvrir un fichier
  assert.ok(!SHORTCUTS.markStart.match(key("i", { metaKey: true }), true));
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
  for (const id of ["playPause", "markStart", "markEnd", "seekBack", "seekForward", "focusImport"] as const) {
    assert.ok(!allowedHere(id, "editable", key("x")), id);
  }
  assert.ok(allowedHere("addClip", "editable", key("Enter")));
  assert.ok(allowedHere("leaveField", "editable", key("Escape")));
  assert.ok(!allowedHere("leaveField", "page", key("Escape"))); // Échap hors champ : comportement normal
});

test("sur un bouton ou un curseur, Espace et les flèches gardent leur rôle normal", () => {
  assert.ok(!allowedHere("playPause", "control", key(" ")));
  assert.ok(!allowedHere("seekForward", "control", key("ArrowRight")));
  assert.ok(allowedHere("markStart", "control", key("i")));
  assert.ok(allowedHere("playPause", "page", key(" ")));
});

test("touche maintenue : seules les flèches se répètent", () => {
  assert.ok(allowedHere("seekForward", "page", key("ArrowRight", { repeat: true })));
  assert.ok(!allowedHere("addClip", "page", key("Enter", { ctrlKey: true, repeat: true })));
  assert.ok(!allowedHere("playPause", "page", key(" ", { repeat: true })));
});

test("notation adaptée au système dans les infobulles", () => {
  assert.equal(formatShortcut("addClip", false), "Ctrl+Entrée");
  assert.equal(formatShortcut("addClip", true), "⌘ Entrée");
  assert.equal(withShortcut("Tout exporter", "exportAll", false), "Tout exporter (Ctrl+Entrée)");
  assert.equal(withShortcut("Lecture", "playPause", true), "Lecture (Espace)");
});

test("Suppr / Delete : supprime l'extrait sélectionné, jamais pendant la frappe", () => {
  assert.ok(SHORTCUTS.removeClip.match(key("Delete"), false));
  assert.ok(SHORTCUTS.removeClip.match(key("Delete"), true));
  assert.ok(SHORTCUTS.removeClip.match(key("Backspace"), false), "Delete / Retour arrière");
  assert.ok(SHORTCUTS.removeClip.match(key("Backspace"), true), "touche « delete » des Mac");
  assert.ok(!SHORTCUTS.removeClip.match(key("Backspace", { metaKey: true }), true));
  assert.ok(!allowedHere("removeClip", "editable", key("Backspace")), "dans un champ : efface du texte");
  assert.ok(!SHORTCUTS.removeClip.match(key("Delete", { ctrlKey: true }), false));
  assert.ok(!SHORTCUTS.removeClip.match(key("Delete", { shiftKey: true }), false));
  assert.ok(allowedHere("removeClip", "page", key("Delete")));
  assert.ok(allowedHere("removeClip", "control", key("Delete")), "après un clic sur l'extrait");
  assert.ok(!allowedHere("removeClip", "editable", key("Delete")), "dans un champ : efface du texte");
  assert.ok(!allowedHere("removeClip", "page", key("Delete", { repeat: true })), "touche maintenue : un seul");
  assert.equal(formatShortcut("removeClip", false), "Suppr");
});
