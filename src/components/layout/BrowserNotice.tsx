"use client";

import { useEffect, useState } from "react";
import { IconAlert } from "@/components/ui/icons";
import { checkCapabilities, type Capabilities } from "@/lib/video/capabilities";

/**
 * Bandeau affiché dès le montage quand ce navigateur ne pourra pas exporter en MP4 (H.264),
 * pour ne pas découvrir le problème seulement à la fin (cas de Firefox aujourd'hui).
 */
export default function BrowserNotice() {
  const [caps, setCaps] = useState<Capabilities | null>(null);
  useEffect(() => {
    checkCapabilities().then(setCaps).catch(() => setCaps(null));
  }, []);
  if (!caps || caps.h264720) return null;

  return (
    <div role="status" className="border-b border-warning/25 bg-warning/[0.08] px-4 py-2.5 sm:px-5">
      <p className="flex items-start gap-2 text-[13px] leading-snug text-warning">
        <IconAlert className="mt-0.5 h-3.5 w-3.5 shrink-0" />
        {caps.webcodecs
          ? "Ce navigateur ne sait pas créer de vidéo MP4 (H.264). Vous pouvez monter vos clips, mais pour les exporter, ouvrez le site dans Chrome ou Edge."
          : "Ce navigateur ne sait pas encoder de vidéo. Pour exporter vos clips, utilisez une version récente de Chrome ou Edge."}
      </p>
    </div>
  );
}
