// Copie les fichiers de MediaPipe dans public/mediapipe, pour que le site les serve lui-même
// (aucun chargement depuis un serveur extérieur) :
// - repérage des visages : node_modules/@mediapipe/tasks-vision/wasm → public/mediapipe/wasm ;
// - reconnaissance des sons : moteur WebAssembly de node_modules/@mediapipe/tasks-audio/wasm →
//   public/mediapipe/wasm-audio (la variante « module », inutilisée, n'est pas copiée : 22 Mo de moins
//   à publier), et sa bibliothèque en version « script classique » (audio_bundle.js) →
//   public/mediapipe/audio/tasks-audio.js, chargée par le classeur (public/mediapipe/sound-worker.js).
// Lancé automatiquement avant « npm run dev » et « npm run build ». Un paquet absent n'empêche
// pas le reste : la fonction correspondante est simplement indisponible.
import { copyFileSync, cpSync, existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const pkgDir = (name) => join(root, "node_modules", "@mediapipe", name);

// Visages
const vision = join(pkgDir("tasks-vision"), "wasm");
if (existsSync(vision)) {
  const to = join(root, "public", "mediapipe", "wasm");
  mkdirSync(to, { recursive: true });
  cpSync(vision, to, { recursive: true });
  console.log("MediaPipe : fichiers copies dans public/mediapipe/wasm");
} else {
  console.warn("MediaPipe (visages) n'est pas installe : cadrage automatique indisponible (lancez scripts/installer-mediapipe.sh).");
}

// Sons
const audio = pkgDir("tasks-audio");
if (existsSync(join(audio, "wasm"))) {
  const to = join(root, "public", "mediapipe", "wasm-audio");
  mkdirSync(to, { recursive: true });
  for (const name of readdirSync(join(audio, "wasm"))) {
    if (name.includes("module")) {
      rmSync(join(to, name), { force: true });
      continue;
    }
    copyFileSync(join(audio, "wasm", name), join(to, name));
  }
  // Bibliothèque en « script classique » (variable globale Audio) : le classeur la charge avec
  // importScripts, ce qui permet ensuite à MediaPipe de charger son WebAssembly dans le « worker ».
  const bundle = join(audio, "audio_bundle.js");
  if (existsSync(bundle)) {
    mkdirSync(join(root, "public", "mediapipe", "audio"), { recursive: true });
    copyFileSync(bundle, join(root, "public", "mediapipe", "audio", "tasks-audio.js"));
    console.log("MediaPipe : sons copies dans public/mediapipe/wasm-audio et public/mediapipe/audio");
  } else {
    console.warn("MediaPipe (sons) : bibliotheque audio_bundle.js introuvable. Reconnaissance des sons indisponible.");
  }
} else {
  console.warn("MediaPipe (sons) n'est pas installe : reconnaissance des sons indisponible (lancez scripts/installer-sons.sh).");
}
