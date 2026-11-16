/*
 * Classeur de sons de Clips Studio : modèle YAMNet (Google, licence Apache 2.0) exécuté par
 * MediaPipe dans un « worker », c'est-à-dire à côté de la page : le calcul ne fige jamais
 * l'interface. Tout se passe dans le navigateur ; le son ne quitte pas l'ordinateur.
 *
 * Fichiers servis par le site lui-même (scripts/copier-mediapipe.mjs et scripts/installer-sons.sh) :
 *   /mediapipe/audio/tasks-audio.js   bibliothèque MediaPipe (script classique : variable globale Audio)
 *   /mediapipe/wasm-audio/            moteur WebAssembly
 *   /mediapipe/models/yamnet.tflite   modèle (521 catégories de sons)
 *
 * Messages reçus : { type: "init", bundle, wasm, model } puis { type: "classify", id, start, samples }
 * (son mono à 16 kHz en entiers 16 bits ou en nombres à virgule, en multiples de 15 600 échantillons
 * = 0,975 s).
 * Réponses : { type: "ready", ms } | { type: "error", message } |
 *            { type: "frames", id, start, frames: [{ t, cats: [[indice, note]] }], names, ms }.
 * Ce fichier est écrit en JavaScript simple (pas de TypeScript) : il est servi tel quel.
 */
"use strict";

var FRAME_SECONDS = 0.975;
var classifier = null;
var ready = null;
var known = {};

// MediaPipe écrit des messages d'information (« INFO: … ») dans console.error : écartés.
var originalError = console.error;
console.error = function () {
  if (typeof arguments[0] === "string" && arguments[0].indexOf("INFO:") === 0) return;
  originalError.apply(console, arguments);
};

function init(msg) {
  var started = performance.now();
  importScripts(msg.bundle);
  var lib = self.Audio;
  if (!lib || !lib.AudioClassifier || !lib.FilesetResolver) throw new Error("bibliothèque MediaPipe illisible");
  return lib.FilesetResolver.forAudioTasks(msg.wasm)
    .then(function (fileset) {
      return lib.AudioClassifier.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: msg.model, delegate: "CPU" },
        maxResults: 15,
        scoreThreshold: 0.05,
      });
    })
    .then(function (c) {
      classifier = c;
      // Premier calcul à vide : prépare le moteur (sinon compté dans la première trame).
      classifier.classify(new Float32Array(15600), 16000);
      return performance.now() - started;
    });
}

function classify(msg) {
  var started = performance.now();
  var samples = msg.samples;
  if (samples instanceof Int16Array) {
    var f = new Float32Array(samples.length);
    for (var k = 0; k < samples.length; k++) f[k] = samples[k] / 32768;
    samples = f;
  }
  var results = classifier.classify(samples, 16000) || [];
  var frames = [];
  var names = {};
  for (var r = 0; r < results.length; r++) {
    var res = results[r];
    var head = res.classifications && res.classifications[0];
    var cats = [];
    var list = (head && head.categories) || [];
    for (var c = 0; c < list.length; c++) {
      var cat = list[c];
      var name = cat.categoryName || cat.displayName || "";
      if (!known[cat.index]) {
        known[cat.index] = true;
        names[cat.index] = name;
      }
      cats.push([cat.index, Math.round(cat.score * 1000) / 1000]);
    }
    var offset = typeof res.timestampMs === "number" ? res.timestampMs / 1000 : r * FRAME_SECONDS;
    frames.push({ t: msg.start + offset, cats: cats });
  }
  return { type: "frames", id: msg.id, start: msg.start, frames: frames, names: names, ms: performance.now() - started };
}

self.onmessage = function (event) {
  var msg = event.data || {};
  if (msg.type === "init") {
    try {
      ready = init(msg);
    } catch (e) {
      ready = Promise.reject(e);
    }
    ready.then(
      function (ms) {
        self.postMessage({ type: "ready", ms: ms });
      },
      function (e) {
        self.postMessage({ type: "error", message: String((e && e.message) || e) });
      },
    );
    return;
  }
  if (msg.type === "classify") {
    if (!ready) {
      self.postMessage({ type: "failed", id: msg.id, message: "classeur non initialisé" });
      return;
    }
    ready
      .then(function () {
        self.postMessage(classify(msg));
      })
      .catch(function (e) {
        self.postMessage({ type: "failed", id: msg.id, message: String((e && e.message) || e) });
      });
  }
};
