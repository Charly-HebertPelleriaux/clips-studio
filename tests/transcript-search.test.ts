import assert from "node:assert/strict";
import { test } from "node:test";
import type { TranscriptWord } from "../src/lib/ai/transcript";
import { createClip, type Clip } from "../src/lib/edit-plan";
import {
  buildSearchIndex,
  clipRangeForHit,
  hitExcerpt,
  locateHit,
  normalizeForSearch,
  searchTranscript,
} from "../src/lib/transcript-search";
import { TIGHTEN_ENGINE } from "../src/lib/tighten";

/** Une phrase → mots de 0,3 s espacés de 0,4 s, à partir de `at`. */
function says(text: string, at = 0, step = 0.4): TranscriptWord[] {
  return text.split(" ").map((w, i) => ({ text: w, start: at + i * step, end: at + i * step + 0.3 }));
}

const search = (words: TranscriptWord[], q: string) => searchTranscript(buildSearchIndex(words), q);
const found = (words: TranscriptWord[], q: string) =>
  search(words, q).hits.map((h) => words.slice(h.from, h.to + 1).map((w) => w.text).join(" "));

test("forme de recherche : minuscules, sans accents, ligatures ni ponctuation", () => {
  assert.equal(normalizeForSearch("  Déjà, l'ŒUVRE — peut-être ! "), "deja l oeuvre peut etre");
  assert.equal(normalizeForSearch("C’est « génial »…"), "c est genial");
  assert.equal(normalizeForSearch("?!"), "");
});

test("accents, majuscules et ponctuation n'empêchent pas de trouver", () => {
  const words = says("Bon, alors c'est déjà l'œuvre la plus connue. Peut-être pas !");
  assert.deepEqual(found(words, "DEJA"), ["déjà"]);
  assert.deepEqual(found(words, "bon alors"), ["Bon, alors"]);
  assert.deepEqual(found(words, "bon, alors"), ["Bon, alors"]);
  assert.deepEqual(found(words, "oeuvre"), ["l'œuvre"]);
  assert.deepEqual(found(words, "c’est déjà"), ["c'est déjà"]);
  assert.deepEqual(found(words, "peut etre pas"), ["Peut-être pas"]);
  assert.deepEqual(found(words, "connue peut"), ["connue. Peut-être"], "la fin de phrase n'arrête pas la recherche");
});

test("début de mot obligatoire, fin de mot libre", () => {
  const words = says("le chat du château achète des chats");
  assert.deepEqual(found(words, "chat"), ["chat", "château", "chats"]);
  assert.deepEqual(found(words, "hat"), [], "pas au milieu d'un mot");
});

test("ordre de la vidéo, horodatages réels, sans doublon", () => {
  const words = [...says("on y va on y va", 10), ...says("on y va", 100)];
  const r = search(words, "on y va");
  assert.equal(r.total, 3);
  const fixed = r.hits.map((h) => [+h.start.toFixed(2), h.end === null ? null : +h.end.toFixed(2)]);
  assert.deepEqual(fixed, [[10, 11.1], [11.2, 12.3], [100, 101.1]]);
});

test("fin inconnue quand le mot n'a pas de durée ; recherche trop courte ignorée", () => {
  const words: TranscriptWord[] = [{ text: "Bonjour", start: 5, end: 5 }];
  assert.equal(search(words, "bonjour").hits[0].end, null);
  assert.equal(search(words, "b").total, 0);
  assert.equal(search(words, " ,; ").query, "");
  assert.equal(search([], "bonjour").total, 0);
});

test("mots de ponctuation seule : ignorés sans décaler les résultats", () => {
  const words: TranscriptWord[] = [
    { text: "Alors", start: 0, end: 0.3 },
    { text: "—", start: 0.3, end: 0.4 },
    { text: "voilà", start: 0.5, end: 0.8 },
  ];
  const r = search(words, "alors voila");
  assert.equal(r.total, 1);
  assert.deepEqual([r.hits[0].from, r.hits[0].to], [0, 2]);
});

test("nombre de résultats limité, total exact", () => {
  const words = says(Array.from({ length: 30 }, () => "oui").join(" "));
  const r = searchTranscript(buildSearchIndex(words), "oui", 5);
  assert.equal(r.hits.length, 5);
  assert.equal(r.total, 30);
});

test("extrait : quelques mots autour, arrêté par une longue pause", () => {
  const words = [...says("tout à fait d'accord", 0), ...says("le point clé c'est la régularité au quotidien", 10)];
  const r = search(words, "regularite");
  const e = hitExcerpt(words, r.hits[0], 3);
  assert.equal(e.match, "régularité");
  assert.equal(e.before, "clé c'est la");
  assert.equal(e.after, "au quotidien");
  assert.deepEqual(e.more, { before: true, after: false });
  const first = hitExcerpt(words, search(words, "le point").hits[0], 8);
  assert.equal(first.before, "", "la pause de 9 s coupe l'extrait");
});

function clipWith(start: number, end: number, cuts: { start: number; end: number }[] = []): Clip {
  const c = createClip(start, end);
  c.tighten = { enabled: true, cuts: cuts.map((x) => ({ ...x, kind: "silence" as const })), engine: TIGHTEN_ENGINE, basis: "audio", range: [start, end] };
  return c;
}

test("place dans le montage : hors clip, dans un clip, ou dans un passage retiré", () => {
  const clips = [clipWith(10, 30, [{ start: 12, end: 14 }]), clipWith(50, 70)];
  assert.deepEqual(locateHit(5, clips), { kind: "outside" });
  const inside = locateHit(20, clips);
  assert.equal(inside.kind, "clip");
  if (inside.kind === "clip") {
    assert.equal(inside.number, 1);
    assert.equal(inside.output, 8, "2 s retirées avant : 20 − 10 − 2");
    assert.equal(inside.removed, false);
    assert.equal(inside.resume, 20);
  }
  const cut = locateHit(13, clips);
  assert.ok(cut.kind === "clip" && cut.removed && cut.resume === 14, "passage retiré : la lecture reprend après la coupe");
  const second = locateHit(50, clips);
  assert.ok(second.kind === "clip" && second.number === 2 && second.output === 0);
  assert.deepEqual(locateHit(30, clips), { kind: "outside" }, "fin d'un clip exclue");
  // Coupes désactivées : l'horodatage du clip ne les retire plus.
  const off = clipWith(10, 30, [{ start: 12, end: 14 }]);
  off.tighten!.enabled = false;
  const plain = locateHit(20, [off]);
  assert.ok(plain.kind === "clip" && plain.output === 10 && !plain.removed);
});

test("nouveau clip autour d'un passage : début de phrase, 15 à 45 s, sans chevauchement", () => {
  // Phrases de 10 mots (4 s), une toutes les 5 s, sur 2 minutes.
  const words: TranscriptWord[] = [];
  for (let s = 0; s < 120; s += 5) words.push(...says(`phrase numéro ${s} avec quelques mots pour remplir ici.`, s));
  const duration = 120;
  const hit = search(words, "numero 40").hits[0];
  const r = clipRangeForHit(hit, words, duration, []);
  assert.ok(r);
  assert.equal(r.start, 39.8, "début de la phrase, petite marge");
  assert.ok(r.end - r.start >= 15 && r.end - r.start <= 45);
  assert.ok(r.start <= hit.start && hit.start < r.end);

  // Passage déjà dans un clip : pas de nouveau clip.
  assert.equal(clipRangeForHit(hit, words, duration, [{ start: 35, end: 60 }]), null);
  // Clip juste après : le nouveau clip s'arrête avant lui (et recule pour garder 15 s).
  const before = clipRangeForHit(hit, words, duration, [{ start: 50, end: 80 }]);
  assert.ok(before && before.end <= 50 && before.end - before.start >= 15 - 0.01 && before.start <= hit.start);
  // Clip juste avant : le nouveau clip commence après lui.
  const after = clipRangeForHit(hit, words, duration, [{ start: 10, end: 40.5 }]);
  assert.equal(after, null, "le passage (40 s) est dans le clip");
  const after2 = clipRangeForHit(hit, words, duration, [{ start: 10, end: 39.9 }]);
  assert.ok(after2 && after2.start >= 39.9);
  // Trop serré entre deux clips : impossible.
  assert.equal(clipRangeForHit(hit, words, duration, [{ start: 0, end: 35 }, { start: 45, end: 90 }]), null);
});

test("nouveau clip en fin de vidéo : il recule pour durer 15 s", () => {
  const words = says("et voilà c'est la fin de la vidéo merci", 110);
  const hit = search(words, "merci").hits[0];
  const r = clipRangeForHit(hit, words, 115, []);
  assert.ok(r);
  assert.equal(r.end, 115);
  assert.ok(r.end - r.start >= 15 - 0.01);
});

test("position demandée au studio : pour ce clip seulement, une seule fois", async () => {
  const { requestSeek, takeSeek } = await import("../src/lib/playback");
  requestSeek("a", 42);
  assert.equal(takeSeek("b"), null);
  assert.equal(takeSeek("a"), 42);
  assert.equal(takeSeek("a"), null);
});
