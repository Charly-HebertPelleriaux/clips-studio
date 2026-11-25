import type { MetadataRoute } from "next";
import { PRODUCT } from "@/config/product";

// Site statique (output: "export") : le fichier est écrit une fois, au build.
export const dynamic = "force-static";

/** Pages publiques seulement : les écrans de travail portent noindex. */
export default function sitemap(): MetadataRoute.Sitemap {
  return ["", "/aide", "/offres", "/transparence"].map((path) => ({ url: `${PRODUCT.url}${path}` }));
}
