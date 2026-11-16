// Retire du site construit (dossier out/) :
// - le modèle d'amélioration IA (out/models/*.bin) : réservé aux offres Pro et Ultra, il est servi par
//   Supabase Storage (dossier privé « modeles ») et ne doit jamais être publié avec le site ;
// - les vidéos de mesure de public/samples (test-*, test_*).
// Elles servent seulement en développement (npm run dev, qui lit public/ directement) ; publiées,
// elles pèseraient environ 300 Mo et dépassent la taille maximale d'un fichier chez Cloudflare (25 Mo).
// La vidéo de démonstration (demo.mp4), utilisée par le bouton « vidéo de test », est gardée.
// Lancé automatiquement après « npm run build ».
import { existsSync, readdirSync, rmSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const out = join(dirname(fileURLToPath(import.meta.url)), "..", "out");

const models = join(out, "models");
if (existsSync(models)) {
  for (const name of readdirSync(models)) {
    if (!name.endsWith(".bin")) continue;
    rmSync(join(models, name), { force: true });
    console.log(`Site construit : modele ${name} retire de out/models (servi par Supabase Storage).`);
  }
}

const dir = join(out, "samples");
if (!existsSync(dir)) process.exit(0);

let removed = 0;
let bytes = 0;
for (const name of readdirSync(dir)) {
  if (!/^test[-_]/i.test(name)) continue;
  const path = join(dir, name);
  bytes += statSync(path).size;
  rmSync(path, { force: true });
  removed++;
}
if (removed > 0) {
  console.log(`Site construit : ${removed} video(s) de mesure retiree(s) de out/samples (${Math.round(bytes / 1e6)} Mo).`);
}
