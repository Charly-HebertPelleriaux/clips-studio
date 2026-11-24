"use client";

/**
 * Brand Kit : identité choisie pour la vidéo ouverte (préférence générale « brandKit », ou réglage
 * propre à la vidéo), et ce qu'elle change sur les clips, prêt à dessiner : logo, couleurs, filigrane
 * (useBrandOverlay) et police (useOverlayFace). Aperçus du studio et de Résultats ; l'export prépare
 * les mêmes choses lui-même (state/project.tsx).
 */
import { useEffect, useMemo, useState } from "react";
import { brandFontOf, type BrandKit } from "@/lib/brand/kit";
import { brandMarkOf, brandOverlayOf, type BrandMark, type BrandOverlay } from "@/lib/brand/logo";
import { loadOverlayFont } from "@/lib/video/overlays";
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

/** Logo, couleurs et filigrane d'une identité (null : aucune identité). */
export function useKitOverlay(kit: BrandKit | null): BrandOverlay | null {
  const mark = useKitMark(kit);
  const primary = kit?.colors.primary;
  const watermark = kit?.watermark.enabled ? kit.watermark.text : "";
  const present = Boolean(kit);
  return useMemo(
    () => (present ? brandOverlayOf({ colors: { primary }, watermark: { enabled: Boolean(watermark), text: watermark } } as BrandKit, mark) : null),
    [present, primary, watermark, mark],
  );
}

/**
 * Police à dessiner pour une identité (celle des sous-titres sinon), une fois chargée. Pendant le
 * chargement d'une nouvelle police, la précédente reste utilisée (rien ne disparaît de l'aperçu).
 */
export function useOverlayFace(kit: BrandKit | null): string | null {
  const font = brandFontOf(kit?.font);
  const [face, setFace] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    loadOverlayFont(font).then((f) => {
      if (alive) setFace(f);
    });
    return () => {
      alive = false;
    };
  }, [font]);
  return face;
}

/** Logo, couleurs et filigrane à dessiner sur les clips de la vidéo ouverte. */
export function useBrandOverlay(): BrandOverlay | null {
  return useKitOverlay(useActiveBrandKit());
}

/** Police des sous-titres et de l'accroche des clips de la vidéo ouverte. */
export function useActiveOverlayFace(): string | null {
  return useOverlayFace(useActiveBrandKit());
}
