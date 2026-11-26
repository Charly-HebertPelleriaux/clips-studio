import { ImageResponse } from "next/og";
import { PRODUCT } from "@/config/product";

/** Image des aperçus de partage (og:image), fabriquée une fois au build. */
export const dynamic = "force-static";
export const alt = PRODUCT.name;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default function OpenGraphImage() {
  return new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", justifyContent: "center", padding: 96, background: "#121214", color: "#fff" }}>
        <div style={{ display: "flex", alignItems: "center", gap: 32 }}>
          <div style={{ width: 24, height: 120, borderRadius: 12, background: "#ff5a36" }} />
          <div style={{ fontSize: 104, fontWeight: 700 }}>{PRODUCT.name}</div>
        </div>
        <div style={{ marginTop: 40, fontSize: 48, color: "#b4b4bc" }}>{PRODUCT.tagline}</div>
      </div>
    ),
    size,
  );
}
