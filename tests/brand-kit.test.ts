/**
 * Brand Kit, étape 5a (24/11) : identités relues sans confiance, logo accepté seulement en image
 * PNG / WebP, place du logo sur l'image, fusion navigateur ⇄ compte, préférence « brandKit ».
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { brandOverlayOf } from "../src/lib/brand/logo";
import { highlightColor } from "../src/lib/video/overlays";
import { brandCardsOf, cardFrames, cardTextColor, CARD_ANIMATION, contrastRatio, BRAND_FONTS, brandFontOf, BRAND_KITS_MAX, cleanBrandKit, cleanBrandKits, isBrandLogo, logoRect, mergeOnSignIn, newBrandKit, type BrandKit } from "../src/lib/brand/kit";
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
    cards: { intro: { enabled: false, text: "" }, outro: { enabled: false, text: "" }, seconds: 1.5 },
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

test("Brand Kit 5c : cartons relus sans confiance, désactivés par défaut", () => {
  assert.deepEqual(newBrandKit(ID, "x").cards, { intro: { enabled: false, text: "" }, outro: { enabled: false, text: "" }, seconds: 1.5 });
  const kit = cleanBrandKit({ id: ID, cards: { intro: { enabled: true, text: "  Salut  " }, outro: { enabled: "oui", text: 5 }, seconds: 7 } })!;
  assert.deepEqual(kit.cards, { intro: { enabled: true, text: "Salut" }, outro: { enabled: false, text: "" }, seconds: 1.5 });
  assert.equal(cleanBrandKit({ id: ID, cards: { seconds: 2 } })!.cards.seconds, 2);
});

test("Brand Kit 5c : texte des cartons lisible, contenu par défaut", () => {
  // Couleur secondaire gardée si elle se lit sur la principale, sinon noir ou blanc.
  assert.equal(cardTextColor("#7c3aed", "#ffffff"), "#ffffff");
  assert.equal(cardTextColor("#ffd43b", "#ffffff"), "#111113");
  assert.equal(cardTextColor("#101010", "#151515"), "#ffffff");
  assert.ok(Math.abs(contrastRatio("#000000", "#ffffff") - 21) < 1e-9);
  const base = { ...newBrandKit(ID, "Ma chaîne"), colors: { primary: "#7c3aed", secondary: "#ffffff" } };
  assert.equal(brandCardsOf(base), null);
  const both = { ...base, cards: { intro: { enabled: true, text: "" }, outro: { enabled: true, text: "Abonne-toi !" }, seconds: 2 as const } };
  // Sans logo et sans texte : le nom de l'identité ; avec un logo : logo seul.
  assert.deepEqual(brandCardsOf(both), {
    intro: { text: "Ma chaîne", background: "#7c3aed", color: "#ffffff" },
    outro: { text: "Abonne-toi !", background: "#7c3aed", color: "#ffffff" },
    seconds: 2,
  });
  assert.equal(brandCardsOf({ ...both, logo: PNG })!.intro!.text, "");
  assert.equal(brandOverlayOf(both, null)!.cards!.seconds, 2);
});

test("Brand Kit 5c : images d'un carton sans trou, peu nombreuses une fois l'animation finie", () => {
  for (const [seconds, frame] of [[1.5, 1 / 30], [2, 1 / 60], [1, 1 / 24], [1.5, 0]] as const) {
    const frames = cardFrames(seconds, frame);
    let at = 0;
    for (const f of frames) {
      assert.ok(Math.abs(f.start - at) < 1e-9, JSON.stringify(f));
      assert.ok(f.duration > 0);
      at += f.duration;
    }
    assert.ok(Math.abs(at - seconds) < 1e-9, `${seconds} s`);
    // 30 images/s au plus pendant l'animation, puis une toutes les 0,5 s.
    assert.ok(frames.length <= Math.ceil(CARD_ANIMATION * 30) + Math.ceil(seconds / 0.5) + 1, String(frames.length));
    assert.ok(frames.at(-1)!.t === CARD_ANIMATION);
  }
});
