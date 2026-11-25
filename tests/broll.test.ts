/**
 * B-Roll automatiques : réglage désactivé par défaut, offres Pro et Ultra, mots-clés normalisés
 * comme sur le serveur, contrôle de ce que renvoie la fonction « broll » (Pixabay seulement),
 * choix de la meilleure vidéo sans répétition, passage montré à un instant donné.
 */
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { activeBroll, brollBounds, brollClipRequest, brollComposition, brollMediaTime, chooseBroll, mediaScore, usedBrollMedia } from "../src/lib/broll/plan";
import { checkCandidate, checkProposedSlots, isBrollMediaUrl, normalizeBrollQuery, type ProposedSlot } from "../src/lib/broll/search";
import type { BrollMedia, Clip, ClipBroll, Composition } from "../src/lib/edit-plan";
import { TIGHTEN_ENGINE } from "../src/lib/tighten";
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
});

test("mots-clés : même normalisation dans le site et dans la fonction serveur", () => {
  const body = (src: string, name: string) => {
    const m = new RegExp(`function ${name}\\(raw: string\\): string \\{([\\s\\S]*?)\\n\\}`).exec(src);
    assert.ok(m, `${name} introuvable`);
    return m[1].replace(/\s+/g, " ").trim();
  };
  const server = readFileSync(new URL("../supabase/functions/broll/index.ts", import.meta.url), "utf8");
  const client = readFileSync(new URL("../src/lib/broll/search.ts", import.meta.url), "utf8");
  assert.equal(body(client, "normalizeBrollQuery"), body(server, "normalizeQuery"));
});

const media = (id: string, w: number, h: number, duration = 15): BrollMedia => ({
  provider: "pixabay",
  id,
  page: `https://pixabay.com/videos/x-${id}/`,
  author: "Jane",
  authorUrl: null,
  duration,
  thumb: `https://cdn.pixabay.com/video/${id}.jpg`,
  preview: { url: `https://cdn.pixabay.com/video/${id}_tiny.mp4`, width: Math.round(w / 3), height: Math.round(h / 3) },
  hd: { url: `https://cdn.pixabay.com/video/${id}_large.mp4`, width: w, height: h },
});

test("vidéos renvoyées : seules des adresses https de Pixabay sont acceptées", () => {
  assert.equal(isBrollMediaUrl("https://cdn.pixabay.com/video/x.mp4"), true);
  assert.equal(isBrollMediaUrl("http://cdn.pixabay.com/video/x.mp4"), false);
  assert.equal(isBrollMediaUrl("https://videos.pexels.com/x.mp4"), false);
  assert.equal(isBrollMediaUrl("https://evil.example/pixabay.com/x.mp4"), false);
  assert.equal(isBrollMediaUrl("https://pixabay.com.evil.example/x.mp4"), false);

  const good = media("7", 3840, 2160);
  assert.deepEqual(checkCandidate(good), good);
  assert.equal(checkCandidate({ ...good, hd: { ...good.hd, url: "https://evil.example/v.mp4" } }), null);
  assert.equal(checkCandidate({ ...good, provider: "pexels" }), null);
  assert.equal(checkCandidate({ ...good, duration: 0 }), null);
  assert.equal(checkCandidate({ ...good, author: "" })?.author, "Pixabay");
});

test("passages proposés : dans le clip, durée raisonnable, sans chevauchement, 3 au plus", () => {
  const clip = { start: 100, end: 140 };
  const slot = (start: number, end: number, query = "city night") => ({ start, end, query, why: "", candidates: [media("1", 1080, 1920)] });
  const out = checkProposedSlots(
    [slot(95, 99), slot(110, 113), slot(112, 115, "overlap"), slot(120, 121.2), slot(125, 140.5), slot(126, 140), slot(126, 131), slot(130, 120), slot(131, 133, "  ")],
    clip,
  );
  assert.deepEqual(
    out.map((s) => [s.start, s.end]),
    [
      [110, 113],
      [120, 121.2],
      [126, 131],
    ],
  );
  assert.equal(out[0].candidates.length, 1);
  assert.deepEqual(checkProposedSlots("rien", clip), []);
});

test("choix : vidéo verticale et assez longue d'abord, jamais deux fois la même", () => {
  const landscapeHd = media("a", 1920, 1080);
  const landscape4k = media("b", 3840, 2160);
  const vertical = media("c", 1080, 1920);
  const shortVertical = media("d", 1080, 1920, 2);
  assert.ok(mediaScore(vertical, 4) > mediaScore(landscape4k, 4));
  assert.ok(mediaScore(landscape4k, 4) > mediaScore(landscapeHd, 4));
  assert.ok(mediaScore(vertical, 4) > mediaScore(shortVertical, 4));

  let n = 0;
  const id = () => `s${++n}`;
  const proposed: ProposedSlot[] = [
    { start: 10, end: 14, query: "q1", why: "w", candidates: [landscapeHd, vertical, landscape4k] },
    { start: 20, end: 24, query: "q2", why: "w", candidates: [vertical, landscape4k] },
    { start: 30, end: 33, query: "q3", why: "w", candidates: [] },
  ];
  const used = new Set<string>(["b"]);
  const slots = chooseBroll(proposed, used, id);
  assert.equal(slots[0].choice?.id, "c");
  assert.deepEqual(slots[0].alternatives.map((m) => m.id), ["a"]);
  // « c » est déjà montré, « b » l'est ailleurs dans la vidéo : rien d'autre ne convient.
  assert.equal(slots[1].choice, null);
  assert.equal(slots[2].choice, null);
  assert.deepEqual([...used].sort(), ["b", "c"]);
  assert.deepEqual([...usedBrollMedia([{ broll: { status: "ready", slots } }])], ["c"]);
});

test("passage montré : seulement s'il a une vidéo, dans les bornes du clip, vidéo jamais dépassée", () => {
  const slot = { id: "s1", start: 12, end: 16, query: "q", why: "", choice: media("c", 1080, 1920, 3), alternatives: [] };
  const empty = { ...slot, id: "s2", start: 20, end: 24, choice: null };
  const clip: Pick<Clip, "start" | "end" | "broll"> = { start: 10, end: 30, broll: { status: "ready", slots: [slot, empty] } };
  assert.equal(activeBroll(clip, 11), null);
  assert.equal(activeBroll(clip, 12)?.id, "s1");
  assert.equal(activeBroll(clip, 15.9)?.id, "s1");
  assert.equal(activeBroll(clip, 16), null);
  assert.equal(activeBroll(clip, 21), null);
  assert.equal(activeBroll({ ...clip, end: 14 }, 14.5), null);
  assert.equal(activeBroll({ ...clip, broll: { status: "pending", slots: [slot] } }, 13), null);
  assert.equal(brollMediaTime(clip, slot, 13), 1);
  assert.ok(brollMediaTime(clip, slot, 15.9) < 3);
});

test("passage calé sur le montage : bornes sur les changements de plan proches, vidéo au rythme du clip monté", () => {
  const slot = { id: "s1", start: 12.3, end: 15.6, query: "q", why: "", choice: media("c", 1080, 1920, 6), alternatives: [] };
  const composition = {
    segments: [{ start: 10 }, { start: 12 }, { start: 20 }],
    structure: { shots: [{ start: 10 }, { start: 16 }] },
  } as unknown as Composition;
  const clip = { start: 10, end: 30, broll: { status: "ready", slots: [slot] } as ClipBroll, composition, tighten: undefined };
  // 12,3 → 12 (changement de cadrage), 15,6 → 16 (changement de plan) ; rien à moins de 0,5 s : inchangé.
  assert.deepEqual(brollBounds(clip, slot), { start: 12, end: 16 });
  assert.deepEqual(brollBounds(clip, { start: 13, end: 15 }), { start: 13, end: 15 });
  assert.deepEqual(brollBounds({ composition: null }, slot), { start: 12.3, end: 15.6 });
  // Calage qui laisserait moins de 1 s : bornes d'origine.
  assert.deepEqual(brollBounds(clip, { start: 15.4, end: 16.45 }), { start: 15.4, end: 16.45 });
  assert.equal(activeBroll(clip, 12.1)?.id, "s1");
  assert.equal(activeBroll(clip, 15.8)?.id, "s1");
  assert.equal(brollMediaTime(clip, slot, 13), 1);
  // Silence retiré de 13 à 14 : la vidéo d'illustration ne saute pas.
  const tightened = { ...clip, tighten: { enabled: true, cuts: [{ start: 13, end: 14, kind: "silence" as const }], engine: TIGHTEN_ENGINE, basis: "audio" as const } };
  assert.equal(brollMediaTime(tightened, slot, 14), 1);
  assert.equal(brollMediaTime(tightened, slot, 15), 2);
});

test("montage du B-Roll : seulement pour la vidéo montrée", () => {
  const composition = { segments: [] } as unknown as Composition;
  const slot = { id: "s1", start: 12, end: 16, query: "q", why: "", choice: media("c", 1920, 1080, 6), alternatives: [], framing: { media: "c", composition } };
  assert.equal(brollComposition(slot), composition);
  assert.equal(brollComposition({ ...slot, choice: media("d", 1920, 1080, 6) }), null);
  assert.equal(brollComposition({ ...slot, framing: undefined }), null);
});

test("demande : transcription du clip seulement, en lignes horodatées", () => {
  const words = [
    { text: "Avant", start: 5, end: 5.5 },
    { text: "La", start: 10.2, end: 10.4 },
    { text: "bourse", start: 10.4, end: 10.9 },
    { text: "chute.", start: 10.9, end: 11.4 },
    { text: "Après", start: 31, end: 31.5 },
  ];
  const req = brollClipRequest({ id: "c1", start: 10, end: 30 }, words);
  assert.ok(req);
  assert.equal(req.id, "c1");
  assert.equal(req.lines.map((l) => l.text).join(" "), "La bourse chute.");
  assert.equal(brollClipRequest({ id: "c2", start: 40, end: 60 }, words), null);
});

test("studio : retirer un passage, montrer une autre vidéo (l'ancienne reste proposée)", async () => {
  const { removeBrollSlot, swapBrollMedia } = await import("../src/lib/broll/plan");
  const a = media("a", 1080, 1920);
  const b = media("b", 3840, 2160);
  const c = media("c", 1920, 1080);
  const broll = {
    status: "ready" as const,
    slots: [
      { id: "s1", start: 12, end: 16, query: "q1", why: "", choice: a, alternatives: [b, c] },
      { id: "s2", start: 20, end: 24, query: "q2", why: "", choice: null, alternatives: [c] },
    ],
  };
  assert.deepEqual(removeBrollSlot(broll, "s1").slots.map((s) => s.id), ["s2"]);
  const swapped = swapBrollMedia(broll, "s1", "b");
  assert.equal(swapped.slots[0].choice?.id, "b");
  assert.deepEqual(swapped.slots[0].alternatives.map((m) => m.id), ["a", "c"]);
  // Passage sans vidéo : la proposition choisie devient la vidéo montrée.
  const filled = swapBrollMedia(broll, "s2", "c");
  assert.equal(filled.slots[1].choice?.id, "c");
  assert.deepEqual(filled.slots[1].alternatives, []);
  // Vidéo inconnue : rien ne change.
  assert.equal(swapBrollMedia(broll, "s1", "zzz").slots[0].choice?.id, "a");
});

test("studio : déplacer et changer la durée sans sortir du clip ni toucher les voisins", async () => {
  const { adjustBrollSlot } = await import("../src/lib/broll/plan");
  const clip = { start: 10, end: 40 };
  const slot = (id: string, start: number, end: number, duration = 20) => ({
    id,
    start,
    end,
    query: id,
    why: "",
    choice: media(id, 1080, 1920, duration),
    alternatives: [],
  });
  const broll = { status: "ready" as const, slots: [slot("s1", 12, 16), slot("s2", 20, 24, 5), slot("s3", 30, 33)] };
  const at = (b: ClipBroll, id: string) => {
    const s = b.slots.find((x) => x.id === id)!;
    return [s.start, s.end];
  };
  // Déplacer : la durée reste, butée sur le début du clip et sur le voisin.
  assert.deepEqual(at(adjustBrollSlot(broll, clip, "s1", { start: 8 }), "s1"), [10, 14]);
  assert.deepEqual(at(adjustBrollSlot(broll, clip, "s1", { start: 18 }), "s1"), [16, 20]);
  assert.deepEqual(at(adjustBrollSlot(broll, clip, "s3", { start: 38 }), "s3"), [37, 40]);
  // Durée : 1 s au moins, jamais plus longue que la vidéo (5 s), ni sur le voisin.
  assert.deepEqual(at(adjustBrollSlot(broll, clip, "s2", { end: 20.2 }), "s2"), [20, 21]);
  assert.deepEqual(at(adjustBrollSlot(broll, clip, "s2", { end: 29 }), "s2"), [20, 25]);
  assert.deepEqual(at(adjustBrollSlot(broll, clip, "s1", { end: 25 }), "s1"), [12, 20]);
  // Début (bord gauche) : la fin reste ; butée sur la vidéo (5 s), 1 s au moins, butée sur le début du clip.
  assert.deepEqual(at(adjustBrollSlot(broll, clip, "s2", { head: 15 }), "s2"), [19, 24]);
  assert.deepEqual(at(adjustBrollSlot(broll, clip, "s2", { head: 23.8 }), "s2"), [23, 24]);
  assert.deepEqual(at(adjustBrollSlot(broll, clip, "s1", { head: 5 }), "s1"), [10, 16]);
  // Passage inconnu : rien ne change.
  assert.equal(adjustBrollSlot(broll, clip, "zzz", { start: 0 }), broll);
});

test("export : seuls les passages avec une vidéo, dans les bornes du clip, demandent le rendu image par image", async () => {
  const { exportedBrollSlots, hasBroll } = await import("../src/lib/broll/export");
  const { needsCompositing } = await import("../src/lib/edit-plan");
  const v = media("v", 1080, 1920);
  const base = { start: 10, end: 30, aspect: "9:16" as const, id: "c", framing: { mode: "manual" as const, x: 0.5, y: 0.5 } };
  const slots = [
    { id: "in", start: 12, end: 15, query: "a", why: "", choice: v, alternatives: [] },
    { id: "empty", start: 18, end: 20, query: "b", why: "", choice: null, alternatives: [] },
    { id: "out", start: 40, end: 43, query: "c", why: "", choice: v, alternatives: [] },
  ];
  const clip = { ...base, broll: { status: "ready" as const, slots } };
  assert.deepEqual(exportedBrollSlots(clip).map((s) => s.id), ["in"]);
  assert.equal(hasBroll(clip), true);
  assert.equal(needsCompositing(clip), true);
  const none = { ...base, broll: { status: "ready" as const, slots: [slots[1], slots[2]] } };
  assert.equal(hasBroll(none), false);
  assert.equal(needsCompositing(none), false);
  assert.equal(hasBroll({ ...base, broll: { status: "pending" as const, slots: [] } }), false);
});
