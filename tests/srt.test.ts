import assert from "node:assert/strict";
import { test } from "node:test";
import { clipFileStem, type Clip, type Cut, type SubtitleCue } from "../src/lib/edit-plan";
import { buildSrt, clipSrtCues, formatSrtTime, srtBlob, srtStatus } from "../src/lib/srt";
import { editCueText } from "../src/lib/subtitle-edit";
import { TIGHTEN_ENGINE } from "../src/lib/tighten";

/** Mots réguliers : un mot toutes les 0,4 s à partir de `at`. */
function cue(at: number, text: string, end?: number): SubtitleCue {
  const words = text.split(" ").map((w, i) => ({ text: w, start: at + i * 0.4, end: at + i * 0.4 + 0.35 }));
  return { start: at, end: end ?? words[words.length - 1].end, text, words };
}

function clip(cues: SubtitleCue[], extra: Partial<Clip> = {}): Clip {
  return {
    id: "c1",
    start: 100,
    end: 130,
    aspect: "9:16",
    framing: { mode: "manual", x: 0.5, y: 0.5 },
    subtitles: { style: "classic", cues },
    ...extra,
  };
}

/** Silences et hésitations déjà calculés d'après le son (coupes appliquées). */
const tightened = (cuts: Cut[], enabled = true): Clip["tighten"] => ({ enabled, cuts, basis: "audio", engine: TIGHTEN_ENGINE, range: [100, 130] });

test("horodatages : temps du clip (0 = début du clip), ordre chronologique", () => {
  const c = clip([cue(101.2, "Bonjour à tous", 103.5), cue(103.5, "on commence tout de suite", 105.8)]);
  const srt = clipSrtCues(c);
  assert.deepEqual(srt, [
    { start: 1.2, end: 3.5, text: "Bonjour à tous" },
    { start: 3.5, end: 5.8, text: "on commence tout de suite" },
  ]);
  assert.equal(
    buildSrt(srt),
    "1\r\n00:00:01,200 --> 00:00:03,500\r\nBonjour à tous\r\n\r\n2\r\n00:00:03,500 --> 00:00:05,800\r\non commence tout de suite\r\n",
  );
});

test("silences retirés : les sous-titres suivants avancent d'autant ; mot d'hésitation retiré du texte", () => {
  // « euh » (102,0 → 102,35) et le silence qui le suit sont retirés : 0,4 s en moins.
  const c = clip([cue(101.6, "alors euh voilà", 103), cue(104, "la suite arrive", 105.5)], {
    tighten: tightened([{ start: 101.98, end: 102.38, kind: "filler" }]),
  });
  const srt = clipSrtCues(c);
  assert.equal(srt[0].text, "alors voilà");
  assert.equal(srt[0].start, 1.6);
  assert.equal(srt[0].end, 2.6); // 103 − 100 − 0,4
  assert.deepEqual(srt[1], { start: 3.6, end: 5.1, text: "la suite arrive" });
});

test("coupes désactivées par l'utilisateur : temps de la source, texte complet", () => {
  const c = clip([cue(101.6, "alors euh voilà", 103)], { tighten: tightened([{ start: 101.98, end: 102.78, kind: "filler" }], false) });
  assert.deepEqual(clipSrtCues(c), [{ start: 1.6, end: 3, text: "alors euh voilà" }]);
});

test("sous-titre entièrement dans un passage retiré : absent du fichier", () => {
  const c = clip([cue(101, "avant", 102), cue(102.2, "hum", 102.6), cue(103, "après", 104)], {
    tighten: tightened([{ start: 102.1, end: 102.9, kind: "filler" }]),
  });
  assert.deepEqual(
    clipSrtCues(c).map((s) => s.text),
    ["avant", "après"],
  );
});

test("seulement le clip : sous-titres coupés aux bornes, ceux d'avant et d'après exclus", () => {
  const c = clip([cue(95, "hors du clip", 97), cue(99, "à cheval sur le début", 101), cue(129, "à cheval sur la fin", 131), cue(131, "après", 133)]);
  const srt = clipSrtCues(c);
  assert.deepEqual(
    srt.map((s) => s.text),
    ["à cheval sur le début", "à cheval sur la fin"],
  );
  assert.equal(srt[0].start, 0);
  assert.equal(srt[1].end, 30);
});

test("modifications de l'utilisateur : texte corrigé ; texte effacé = sous-titre absent", () => {
  const a = cue(101, "Il m'a dit nom jamais", 103);
  const b = cue(104, "phrase à masquer", 105.5);
  const c = clip([editCueText(a, "Il m'a dit non, jamais."), editCueText(b, "")]);
  const srt = clipSrtCues(c);
  assert.equal(srt.length, 1);
  // Même texte que l'image : apostrophe typographique, virgule et point retirés.
  assert.equal(srt[0].text, "Il m’a dit non jamais");
});

test("aucun chevauchement ni instant négatif, même si la transcription se chevauche", () => {
  const c = clip([cue(102, "deuxième phrase ici", 104), cue(101, "première phrase", 102.8)]);
  const srt = clipSrtCues(c);
  assert.deepEqual(
    srt.map((s) => s.text),
    ["première phrase", "deuxième phrase ici"],
  );
  for (let i = 0; i < srt.length; i++) {
    assert.ok(srt[i].start >= 0 && srt[i].end > srt[i].start);
    if (i > 0) assert.ok(srt[i].start >= srt[i - 1].end, "pas de chevauchement");
  }
});

test("karaoké et viral : les mêmes pages de 3 mots que l'image", () => {
  const cues = [cue(101, "un deux trois sept huit neuf", 103.5)];
  for (const style of ["karaoke", "viral"] as const) {
    const srt = clipSrtCues(clip(cues, { subtitles: { style, cues } }));
    assert.deepEqual(
      srt.map((s) => s.text),
      ["un deux trois", "sept huit neuf"],
    );
    assert.equal(srt[0].end, srt[1].start, "page suivante au mot suivant");
  }
});

test("format : millisecondes, heures, caractères spéciaux sur une ligne", () => {
  assert.equal(formatSrtTime(0), "00:00:00,000");
  assert.equal(formatSrtTime(1.2), "00:00:01,200");
  assert.equal(formatSrtTime(3725.5), "01:02:05,500");
  assert.equal(formatSrtTime(-1), "00:00:00,000");
  assert.equal(buildSrt([{ start: 0, end: 1, text: "a --> b" }]).includes("a --> b"), true, "texte inchangé par buildSrt");
  const c = clip([{ start: 101, end: 102, text: "Élan --> çà" }]);
  assert.equal(clipSrtCues(c)[0].text, "Élan → çà");
});

test("fichier en UTF-8 (avec BOM) : accents préservés", async () => {
  const bytes = new Uint8Array(await srtBlob("1\r\n00:00:00,000 --> 00:00:01,000\r\nÉté à Noël 🎉\r\n").arrayBuffer());
  assert.deepEqual([...bytes.slice(0, 3)], [0xef, 0xbb, 0xbf]);
  assert.equal(new TextDecoder().decode(bytes.slice(3)).includes("Été à Noël 🎉"), true);
});

test("disponibilité : sans sous-titres, calcul des silences en attente, prêt", () => {
  assert.equal(srtStatus(clip([], { subtitles: undefined })), "none");
  assert.equal(srtStatus(clip([cue(101, "bonjour")], { tighten: { enabled: true, cuts: [], engine: TIGHTEN_ENGINE } })), "pending");
  assert.equal(srtStatus(clip([cue(101, "bonjour")], { tighten: { enabled: false, cuts: [], engine: TIGHTEN_ENGINE } })), "ready");
  assert.equal(srtStatus(clip([cue(101, "bonjour")], { tighten: tightened([]) })), "ready");
});

test("nom du fichier : le même que la vidéo exportée, extension .srt", () => {
  assert.equal(clipFileStem("Mon live (partie 1).mp4", 2, "9:16"), "Mon_live_partie_1__clip2_9x16_1080p");
});
