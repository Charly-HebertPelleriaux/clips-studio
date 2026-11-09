/**
 * Usage sans compte : un seul export gratuit dans ce navigateur, ensuite on propose de se connecter.
 *
 * Le compteur est gardé dans le navigateur : quelqu'un d'habile peut l'effacer. C'est voulu et
 * sans risque, car l'export se fait sur l'ordinateur de la personne et ne coûte rien au service.
 * Les fonctions qui coûtent (IA) sont, elles, protégées côté serveur.
 */
import { PRODUCT } from "@/config/product";

export const ANONYMOUS_EXPORTS = 1;
const KEY = `${PRODUCT.fileSlug}:anonymous-exports`;

function used(): number {
  try {
    return Number(localStorage.getItem(KEY) ?? 0) || 0;
  } catch {
    return 0;
  }
}

export function anonymousExportsLeft(): number {
  return Math.max(0, ANONYMOUS_EXPORTS - used());
}

export function countAnonymousExport() {
  try {
    localStorage.setItem(KEY, String(used() + 1));
  } catch {
    /* stockage indisponible : tant pis, l'export reste fait */
  }
}
