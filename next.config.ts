import type { NextConfig } from "next";

/**
 * Configuration Next.js.
 *
 * `output: "export"` produit un site 100 % statique (dossier `out/`) :
 * il pourra être hébergé gratuitement (Cloudflare) sans serveur Node.js.
 * Toute la logique serveur (clés API, crédits) ira dans les fonctions Supabase.
 */
const nextConfig: NextConfig = {
  output: "export",
  reactStrictMode: true,
};

export default nextConfig;
