/**
 * B-Roll automatiques (étape 1) : réglage désactivé par défaut, offres Pro et Ultra, mots-clés
 * normalisés comme sur le serveur, contrôle de ce que renvoie la fonction « broll ».
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { brollQueryReady, checkCandidate, isBrollMediaUrl, normalizeBrollQuery } from "../src/lib/broll/search";
import { brollAllowed, type Offer } from "../src/lib/offer";
import { DEFAULT_PREFERENCES } from "../src/lib/preferences";

const offer = (plan: string, developer = false) => ({ plan, developer }) as unknown as Offer;

test("B-Roll : jamais activés par défaut", () => {
  assert.equal(DEFAULT_PREFERENCES.brollAuto, false);
});

test("B-Roll : offres Pro et Ultra (et compte développeur) seulement", () => {
  assert.equal(brollAllowed(null), false);
  assert.equal(brollAllowed(offer("free")), false);
  assert.equal(brollAllowed(offer("pro")), true);
  assert.equal(brollAllowed(offer("ultra")), true);
  assert.equal(brollAllowed(offer("free", true)), true);
});

test("mots-clés : minuscules, ponctuation retirée, longueur bornée, accents gardés", () => {
  assert.equal(normalizeBrollQuery("  City Traffic, at NIGHT!  "), "city traffic at night");
  assert.equal(normalizeBrollQuery("café 🎉 parisien"), "café parisien");
  assert.equal(normalizeBrollQuery("time-lapse"), "time-lapse");
  assert.ok(normalizeBrollQuery("a".repeat(200)).length <= 60);
  assert.equal(brollQueryReady(normalizeBrollQuery("?!")), false);
  assert.equal(brollQueryReady("ok"), true);
});

test("mots-clés : même normalisation dans le site et dans la fonction serveur", () => {
  const body = (src: string, name: string) => {
    const m = new RegExp(`function ${name}\\(raw: string\\): string \\{([\\s\\S]*?)\\n\\}`).exec(src);
    assert.ok(m, `${name} introuvable`);
    return m[1].replace(/MAX_QUERY/g, "N").replace(/\s+/g, " ").trim();
  };
  const server = readFileSync(new URL("../supabase/functions/broll/index.ts", import.meta.url), "utf8");
  const client = readFileSync(new URL("../src/lib/broll/search.ts", import.meta.url), "utf8");
  assert.equal(body(client, "normalizeBrollQuery"), body(server, "normalizeQuery"));
});

const good = {
  provider: "pexels",
  id: 123,
  page: "https://www.pexels.com/video/city-123/",
  author: "Jane",
  authorUrl: "https://www.pexels.com/@jane",
  duration: 12,
  thumb: "https://images.pexels.com/videos/123/thumb.jpeg",
  preview: { url: "https://videos.pexels.com/video-files/123/sd.mp4", width: 540, height: 960 },
  hd: { url: "https://videos.pexels.com/video-files/123/hd.mp4", width: 1080, height: 1920 },
};

test("candidates : seules des adresses https de Pexels, Vimeo ou Pixabay sont acceptées", () => {
  assert.equal(isBrollMediaUrl("https://cdn.pixabay.com/video/x.mp4"), true);
  assert.equal(isBrollMediaUrl("https://player.vimeo.com/external/1.hd.mp4"), true);
  assert.equal(isBrollMediaUrl("http://videos.pexels.com/x.mp4"), false);
  assert.equal(isBrollMediaUrl("https://evil.example/pexels.com/x.mp4"), false);
  assert.equal(isBrollMediaUrl("https://pexels.com.evil.example/x.mp4"), false);

  const c = checkCandidate(good);
  assert.ok(c);
  assert.equal(c.id, "123");
  assert.equal(c.hd.height, 1920);
  assert.equal(checkCandidate({ ...good, hd: { ...good.hd, url: "https://evil.example/v.mp4" } }), null);
  assert.equal(checkCandidate({ ...good, provider: "youtube" }), null);
  assert.equal(checkCandidate({ ...good, duration: 0 }), null);
  assert.equal(checkCandidate({ ...good, author: "" })?.author, "Pexels");
});
