// Copie les fichiers WebAssembly de MediaPipe dans public/mediapipe/wasm, pour que le site
// les serve lui-même (aucun chargement depuis un serveur extérieur).
// Lancé automatiquement avant « npm run dev » et « npm run build ».
import { cpSync, existsSync, mkdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const from = join(root, "node_modules", "@mediapipe", "tasks-vision", "wasm");
const to = join(root, "public", "mediapipe", "wasm");

if (!existsSync(from)) {
  console.warn("MediaPipe n'est pas installe : cadrage automatique indisponible (lancez scripts/installer-mediapipe.sh).");
  process.exit(0);
}
mkdirSync(to, { recursive: true });
cpSync(from, to, { recursive: true });
console.log("MediaPipe : fichiers copies dans public/mediapipe/wasm");
