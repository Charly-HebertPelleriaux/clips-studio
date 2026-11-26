import assert from "node:assert/strict";
import { test } from "node:test";
import {
  allowedHere,
  describeFocus,
  formatShortcut,
  PAGE_FOCUS,
  repeatAllowed,
  SHORTCUTS,
  withShortcut,
  type FocusContext,
  type FocusTarget,
  type KeyInput,
} from "../src/lib/shortcuts";

const key = (k: string, mods: Partial<KeyInput> = {}): KeyInput => ({
  key: k,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...mods,
});

const focus = (over: Partial<FocusContext>): FocusContext => ({ ...PAGE_FOCUS, ...over });

/** Élément factice : balise, type, rôle, groupes qui le contiennent. */
function el(
  tagName: string,
  { type, role, within = [], editable = false }: { type?: string; role?: string; within?: string[]; editable?: boolean } = {},
): FocusTarget {
  return {
    tagName,
    type,
    isContentEditable: editable,
    getAttribute: (name) => (name === "role" ? role ?? null : null),
    closest: (selector) => (within.some((r) => selector.includes(`[role="${r}"]`)) ? {} : null),
  };
}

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
  const typing = focus({ editable: true });
  for (const id of ["playPause", "seekBack", "seekForward", "focusImport"] as const) {
    assert.ok(!allowedHere(id, typing), id);
  }
  assert.ok(allowedHere("exportClip", typing));
  assert.ok(allowedHere("leaveField", typing));
  assert.ok(!allowedHere("leaveField", PAGE_FOCUS)); // Échap hors champ : comportement normal
});

test("Espace : au lecteur après un clic sur un bouton, au bouton s'il a été atteint au clavier", () => {
  // Avant l'audit du 15/11 : Espace « recliquait » le dernier bouton cliqué (Sélectionner, une option…).
  assert.ok(allowedHere("playPause", focus({ activatesOnSpace: true, pointerFocus: true })));
  assert.ok(!allowedHere("playPause", focus({ activatesOnSpace: true, pointerFocus: false })));
  // Timeline, poignée de l'accroche (rôles ARIA sans action sur Espace) : Espace = lecture
  // (avant : la page défilait).
  assert.ok(allowedHere("playPause", describeFocus(el("DIV", { role: "slider" }))));
  assert.ok(allowedHere("playPause", describeFocus(el("DIV", { role: "button" }))));
  assert.ok(allowedHere("playPause", PAGE_FOCUS));
});

test("flèches : à la lecture sur un simple bouton, au composant qui s'en sert ailleurs", () => {
  // Après un clic sur Lecture, ← / → déplacent la lecture (avant : rien, ou la page défilait).
  assert.ok(allowedHere("seekForward", describeFocus(el("BUTTON"))));
  assert.ok(allowedHere("seekForward", describeFocus(el("A"))));
  // Curseur, groupe d'options, onglets, menus : les flèches leur appartiennent.
  assert.ok(!allowedHere("seekForward", describeFocus(el("INPUT", { type: "range" }))));
  assert.ok(!allowedHere("seekForward", describeFocus(el("BUTTON", { role: "radio", within: ["radiogroup"] }))));
  assert.ok(!allowedHere("seekBack", describeFocus(el("BUTTON", { role: "tab", within: ["tablist"] }))));
  assert.ok(!allowedHere("seekBack", describeFocus(el("DIV", { role: "slider" }))));
});

test("dans un menu ou une fenêtre ouverte, aucun raccourci global", () => {
  const inMenu = describeFocus(el("BUTTON", { role: "menuitem", within: ["menu"] }));
  assert.ok(inMenu.inPopup);
  for (const id of ["playPause", "seekBack", "seekForward", "exportClip", "focusImport"] as const) {
    assert.ok(!allowedHere(id, inMenu), id);
  }
  assert.ok(!allowedHere("playPause", describeFocus(el("BUTTON", { within: ["dialog"] }))));
});

test("Ctrl/⌘+Entrée exporte aussi après un clic sur un bouton", () => {
  assert.ok(allowedHere("exportClip", describeFocus(el("BUTTON"), true)));
  assert.ok(allowedHere("exportClip", describeFocus(el("BUTTON"), false)));
});

test("description du focus : champs, boutons, curseurs", () => {
  assert.deepEqual(describeFocus(null), PAGE_FOCUS);
  assert.deepEqual(describeFocus(el("BODY")), PAGE_FOCUS);
  for (const target of [el("TEXTAREA"), el("SELECT"), el("INPUT", { type: "text" }), el("INPUT", { type: "search" }), el("DIV", { editable: true })]) {
    assert.ok(describeFocus(target).editable, target.tagName);
  }
  assert.ok(!describeFocus(el("INPUT", { type: "checkbox" })).editable);
  assert.ok(describeFocus(el("INPUT", { type: "checkbox" })).activatesOnSpace);
  assert.ok(!describeFocus(el("INPUT", { type: "range" })).editable);
  assert.ok(describeFocus(el("INPUT", { type: "range" })).usesArrows);
  assert.ok(describeFocus(el("BUTTON", { role: "switch" })).activatesOnSpace);
  assert.ok(describeFocus(el("BUTTON"), true).pointerFocus, "focus venu d'un clic");
  assert.ok(!describeFocus(el("BUTTON"), false).pointerFocus, "focus venu du clavier");
  // Un clic sur un bouton puis Espace : lecture ; le même bouton atteint par Tab : Espace le clique.
  assert.ok(allowedHere("playPause", describeFocus(el("BUTTON"), true)));
  assert.ok(!allowedHere("playPause", describeFocus(el("BUTTON"), false)));
});

test("touche maintenue : seules les flèches se répètent", () => {
  assert.ok(repeatAllowed("seekForward", key("ArrowRight", { repeat: true })));
  assert.ok(!repeatAllowed("exportClip", key("Enter", { ctrlKey: true, repeat: true })));
  assert.ok(!repeatAllowed("playPause", key(" ", { repeat: true })));
  assert.ok(repeatAllowed("playPause", key(" ")));
});

test("notation adaptée au système dans les infobulles", () => {
  assert.equal(formatShortcut("exportClip", false), "Ctrl+Entrée");
  assert.equal(formatShortcut("exportClip", true), "⌘ Entrée");
  assert.equal(withShortcut("Exporter le clip", "exportClip", false), "Exporter le clip (Ctrl+Entrée)");
  assert.equal(withShortcut("Lecture", "playPause", true), "Lecture (Espace)");
});

test("studio : onglets 1 à 5 (aussi en AZERTY), zoom, début/fin, liste des raccourcis", () => {
  assert.ok(SHORTCUTS.openTab.match(key("2"), false));
  assert.ok(SHORTCUTS.openTab.match(key("é", { code: "Digit2" }), false)); // AZERTY sans Maj
  assert.ok(SHORTCUTS.openTab.match(key("2", { code: "Numpad2" }), false));
  assert.ok(!SHORTCUTS.openTab.match(key("1", { ctrlKey: true, code: "Digit1" }), false)); // Ctrl+1 : onglet du navigateur
  assert.ok(SHORTCUTS.zoomIn.match(key("+", { shiftKey: true }), false));
  assert.ok(SHORTCUTS.zoomIn.match(key("="), false));
  assert.ok(!SHORTCUTS.zoomIn.match(key("+", { ctrlKey: true }), false)); // zoom du navigateur
  assert.ok(SHORTCUTS.zoomOut.match(key("-"), false));
  assert.ok(SHORTCUTS.showShortcuts.match(key("?", { shiftKey: true }), false));
  assert.ok(SHORTCUTS.seekStart.match(key("Home"), false));
  assert.ok(!SHORTCUTS.seekEnd.match(key("End", { shiftKey: true }), false)); // Maj+Fin : sélection
  // Pendant la frappe : aucun de ces raccourcis (on écrit des chiffres, « ? », « - »).
  for (const id of ["openTab", "zoomIn", "zoomOut", "showShortcuts", "seekStart"] as const) assert.ok(!allowedHere(id, focus({ editable: true })));
  // Début/Fin : laissés au curseur (timeline, réglages) qui s'en sert.
  assert.ok(!allowedHere("seekStart", focus({ usesArrows: true })));
  assert.ok(allowedHere("openTab", focus({ usesArrows: true }))); // depuis la liste des onglets
});
