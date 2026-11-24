"use client";

/**
 * Brand Kit : identité choisie pour la vidéo ouverte (préférence générale « brandKit », ou réglage
 * propre à la vidéo) et son logo prêt à dessiner (aperçus du studio et de Résultats ; l'export le
 * prépare lui-même, state/project.tsx).
 */
import { useEffect, useMemo, useState } from "react";
import type { BrandKit } from "@/lib/brand/kit";
import { brandMarkOf, type BrandMark } from "@/lib/brand/logo";
import { useBrandKits } from "./brand";
import { useEditingPreferences } from "./useEditingPreferences";

export function useActiveBrandKit(): BrandKit | null {
  const kits = useBrandKits();
  const { brandKit } = useEditingPreferences();
  return useMemo(() => kits.find((k) => k.id === brandKit) ?? null, [kits, brandKit]);
}

/**
 * Logo d'une identité, prêt à dessiner (null : pas d'identité, pas de logo). Changer la place, la
 * taille ou l'opacité ne redécode pas l'image : l'aperçu suit tout de suite.
 */
export function useKitMark(kit: BrandKit | null): BrandMark | null {
  const logo = kit?.logo ?? null;
  const [decoded, setDecoded] = useState<{ logo: string; mark: BrandMark | null } | null>(null);
  useEffect(() => {
    if (!logo) return;
    let alive = true;
    brandMarkOf({ logo } as BrandKit).then((mark) => {
      if (alive) setDecoded({ logo, mark });
    });
    return () => {
      alive = false;
    };
  }, [logo]);
  const base = decoded && decoded.logo === logo ? decoded.mark : null;
  const corner = kit?.logoCorner;
  const size = kit?.logoSize;
  const opacity = kit?.logoOpacity;
  return useMemo(
    () => (base && corner && size && opacity !== undefined ? { image: base.image, aspect: base.aspect, corner, size, opacity } : null),
    [base, corner, size, opacity],
  );
}

/** Logo à dessiner sur les clips de la vidéo ouverte. */
export function useBrandMark(): BrandMark | null {
  return useKitMark(useActiveBrandKit());
}
