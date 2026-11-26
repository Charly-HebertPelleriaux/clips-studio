// Ajoute à out/_headers une Content-Security-Policy par page, sans 'unsafe-inline' pour les scripts :
// les scripts inline que Next.js écrit dans chaque page HTML sont autorisés par leur empreinte (sha256).
// Une seule politique pour tout le site dépasserait la longueur maximale d'une ligne de _headers
// chez Cloudflare (2000 caractères) : chaque page a donc sa règle, avec ses seules empreintes.
// Lancé automatiquement après « npm run build ». Les adresses inconnues (page 404) n'ont pas de CSP.
import { createHash } from "node:crypto";
import { appendFileSync, readdirSync, readFileSync } from "node:fs";
import { dirname, join, relative } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "out");

const BASE =
  "upgrade-insecure-requests; frame-ancestors 'none'; base-uri 'self'; object-src 'none'; form-action 'self'; worker-src 'self' blob:; " +
  "script-src 'self' 'wasm-unsafe-eval' https://accounts.google.com https://apis.google.com https://www.dropbox.com";

const SKIP = new Set(["_next", "mediapipe", "models", "samples"]);
function pages(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = join(dir, e.name);
    if (e.isDirectory()) return SKIP.has(e.name) ? [] : pages(p);
    return e.name.endsWith(".html") ? [p] : [];
  });
}

let rules = "\n# Généré par scripts/csp-pages.mjs : ne pas modifier ici.\n";
for (const file of pages(out)) {
  const name = relative(out, file).replace(/\\/g, "/").replace(/\.html$/, "");
  if (name === "404" || name === "_not-found") continue;
  const html = readFileSync(file, "utf8");
  const hashes = new Set();
  for (const [, body] of html.matchAll(/<script(?![^>]*\bsrc=)[^>]*>([\s\S]*?)<\/script>/g)) {
    hashes.add(`'sha256-${createHash("sha256").update(body, "utf8").digest("base64")}'`);
  }
  const line = `  Content-Security-Policy: ${BASE} ${[...hashes].join(" ")}`;
  if (line.length > 2000) throw new Error(`CSP trop longue pour Cloudflare (${line.length} caractères) : ${name}`);
  rules += `\n${name === "index" ? "/" : `/${name}`}\n${line}\n`;
}
appendFileSync(join(out, "_headers"), rules);
console.log("Site construit : CSP par page ajoutée à out/_headers.");
