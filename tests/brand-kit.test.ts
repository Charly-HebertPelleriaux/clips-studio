/**
 * Brand Kit, étape 5a (24/11) : identités relues sans confiance, logo accepté seulement en image
 * PNG / WebP, place du logo sur l'image, fusion navigateur ⇄ compte, préférence « brandKit ».
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { brandOverlayOf } from "../src/lib/brand/logo";
import { highlightColor } from "../src/lib/video/overlays";
import { BRAND_FONTS, brandFontOf, BRAND_KITS_MAX, cleanBrandKit, cleanBrandKits, isBrandLogo, logoRect, mergeOnSignIn, newBrandKit, type BrandKit } from "../src/lib/brand/kit";
import { cleanEditing, DEFAULT_PREFERENCES, EDITING_KEYS } from "../src/lib/preferences";

const ID = "0b9f6f3e-5b1a-4c55-9d0e-2a6f4c1e8b77";
const ID2 = "6d1c2b3a-1111-4222-8333-944455556666";
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==";

test("Brand Kit : identité relue sans confiance", () => {
  const kit = cleanBrandKit({
    id: ID,
    name: "  Ma\u0000 chaîne   gaming  ",
    logo: PNG,
    colors: { primary: "#FF0000", secondary: "red" },
    logoCorner: "bl",
    logoSize: "huge",
    logoOpacity: 0.05,
    font: "comic-sans",
    watermark: { enabled: true, text: "  @ma\nchaîne  ".padEnd(60, "x") },
    updatedAt: 12,
    extra: "ignoré",
  });
  assert.deepEqual(kit, {
    id: ID,
    name: "Ma chaîne gaming",
    logo: PNG,
    colors: { primary: "#ff0000", secondary: "#ffffff" },
    logoCorner: "bl",
    logoSize: "small",
    logoOpacity: 0.3,
    font: "tiktok",
    watermark: { enabled: true, text: "@machaîne xxxxxxxxxxxxxxxxxxxxx".slice(0, 30) },
    updatedAt: 12,
  });
  assert.equal(cleanBrandKit({ id: "pas-un-uuid" }), null);
  assert.equal(cleanBrandKit(null), null);
  // Identifiant donné à part (colonne de la table) : il l'emporte.
  assert.equal(cleanBrandKit({ name: "x" }, ID2)?.id, ID2);
});

test("Brand Kit : seul un logo PNG ou WebP en data URL est accepté", () => {
  assert.ok(isBrandLogo(PNG));
  assert.ok(isBrandLogo("data:image/webp;base64,UklGRg=="));
  assert.ok(!isBrandLogo("data:image/svg+xml;base64,PHN2Zz4="));
  assert.ok(!isBrandLogo("https://exemple.com/logo.png"));
  assert.ok(!isBrandLogo("data:image/png;base64,abc\"><script>"));
  assert.ok(!isBrandLogo(`data:image/png;base64,${"A".repeat(400_000)}`));
  assert.equal(cleanBrandKit({ id: ID, logo: "javascript:alert(1)" })?.logo, null);
});

test("Brand Kit : liste sans doublon, 10 identités au plus", () => {
  const many = Array.from({ length: 14 }, (_, i) => ({ id: `0b9f6f3e-5b1a-4c55-9d0e-2a6f4c1e8b${String(i).padStart(2, "0")}` }));
  assert.equal(cleanBrandKits([...many, many[0]]).length, BRAND_KITS_MAX);
  assert.deepEqual(cleanBrandKits([{ id: ID }, { id: ID }, "x"]).map((k) => k.id), [ID]);
  assert.deepEqual(cleanBrandKits("rien"), []);
});

test("logo : dans le coin choisi, à distance du bord, sans déformation", () => {
  const W = 1080;
  const H = 1920;
  const wide = logoRect(W, H, 3, "tr", "small");
  assert.ok(Math.abs(wide.w / wide.h - 3) < 1e-9);
  assert.ok(Math.abs(W - (wide.x + wide.w) - 54) < 1e-9 && Math.abs(wide.y - 54) < 1e-9, JSON.stringify(wide));
  // Logo carré : sa hauteur est limitée (il ne devient pas énorme).
  const square = logoRect(W, H, 1, "bl", "small");
  assert.ok(square.h <= 0.18 * W * 0.7 + 1e-9 && Math.abs(square.w - square.h) < 1e-9);
  assert.ok(Math.abs(square.x - 54) < 1e-9 && Math.abs(H - (square.y + square.h) - 54) < 1e-9);
  // Plus grand d'une taille à l'autre ; toujours dans l'image, même en paysage.
  assert.ok(logoRect(W, H, 2, "tl", "large").w > logoRect(W, H, 2, "tl", "medium").w);
  for (const corner of ["tl", "tr", "bl", "br"] as const) {
    const r = logoRect(1920, 1080, 0.5, corner, "large");
    assert.ok(r.x >= 0 && r.y >= 0 && r.x + r.w <= 1920 && r.y + r.h <= 1080, JSON.stringify(r));
  }
  // Rapport illisible : traité comme un carré.
  assert.deepEqual(logoRect(W, H, Number.NaN, "tl", "small"), logoRect(W, H, 1, "tl", "small"));
});

test("connexion : le compte fait foi, les identités créées sans compte y sont ajoutées", () => {
  const local = newBrandKit(ID, "Sans compte");
  const deleted = newBrandKit("11111111-2222-4333-8444-555555555555", "Supprimée ailleurs");
  const other = newBrandKit("99999999-2222-4333-8444-555555555555", "Autre compte");
  const remote: BrandKit[] = [newBrandKit(ID2, "Du compte")];
  const { next, upload } = mergeOnSignIn(
    { kits: [local, deleted, other], owners: { [deleted.id]: "moi", [other.id]: "autre" } },
    remote,
    "moi",
  );
  assert.deepEqual(next.kits.map((k) => k.name), ["Du compte", "Sans compte"]);
  assert.deepEqual(upload.map((k) => k.id), [ID]);
  assert.deepEqual(next.owners, { [ID2]: "moi", [ID]: "moi" });
});

test("préférence brandKit : une identité (ou aucune), réglable pour une seule vidéo", () => {
  assert.equal(DEFAULT_PREFERENCES.brandKit, "");
  assert.ok(EDITING_KEYS.includes("brandKit"));
  assert.deepEqual(cleanEditing({ brandKit: ID }), { brandKit: ID });
  assert.deepEqual(cleanEditing({ brandKit: "" }, { overrideOnly: true }), { brandKit: "" });
  assert.deepEqual(cleanEditing({ brandKit: "../../etc" }), {});
});

test("Brand Kit 5b : polices fournies, couleur principale sur l'accroche et le karaoké, filigrane", () => {
  assert.equal(BRAND_FONTS.length, 8);
  assert.equal(brandFontOf("bebas").weight, 400);
  assert.equal(brandFontOf("inconnue").id, "tiktok");
  const kit = { ...newBrandKit(ID, "Marque"), colors: { primary: "#00ff88", secondary: "#ffffff" } };
  const overlay = brandOverlayOf(kit, null)!;
  assert.equal(overlay.hookBox, "#00ff88");
  assert.equal(overlay.accent, "#00ff88");
  // Filigrane : seulement activé ET avec un texte.
  assert.equal(overlay.watermark, null);
  assert.equal(brandOverlayOf({ ...kit, watermark: { enabled: true, text: "" } }, null)!.watermark, null);
  assert.equal(brandOverlayOf({ ...kit, watermark: { enabled: true, text: "@moi" } }, null)!.watermark, "@moi");
  assert.equal(brandOverlayOf(null, null), null);
  // Karaoké : la couleur choisie pour le clip d'abord, puis celle de l'identité, puis l'orange habituel.
  assert.equal(highlightColor({ highlight: "#123456" }, "#00ff88"), "#123456");
  assert.equal(highlightColor({}, "#00ff88"), "#00ff88");
  assert.equal(highlightColor({}, null), "#ff5a36");
});

test("Brand Kit 5b : chaque police de la liste est bien servie par le site (app/layout.tsx)", () => {
  const layout = readFileSync(new URL("../src/app/layout.tsx", import.meta.url), "utf8");
  for (const font of BRAND_FONTS) {
    if (font.id === "tiktok") continue;
    assert.ok(layout.includes(`variable: "${font.cssVar}"`), font.cssVar);
    assert.ok(new RegExp(`variable: "${font.cssVar}"[^}]*preload: false`).test(layout) || layout.includes(`weight: "${font.weight}", variable: "${font.cssVar}"`), font.id);
  }
});
