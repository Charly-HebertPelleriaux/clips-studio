import assert from "node:assert/strict";
import { test } from "node:test";
import { formatBytes, isVideoFile, mergeFiles } from "../src/lib/video-files";

const f = (name: string, size = 100, type = "", lastModified = 1) => ({ name, size, type, lastModified });

test("reconnaît les vidéos par type ou par extension", () => {
  assert.equal(isVideoFile(f("a.mp4", 1, "video/mp4")), true);
  assert.equal(isVideoFile(f("film.MKV")), true); // type souvent vide pour les .mkv
  assert.equal(isVideoFile(f("clip.mov")), true);
  assert.equal(isVideoFile(f("notes.txt", 1, "text/plain")), false);
  assert.equal(isVideoFile(f("photo.jpg", 1, "image/jpeg")), false);
});

test("écarte doublons, non-vidéos et surplus", () => {
  const first = mergeFiles([], [f("a.mp4"), f("b.mov"), f("a.mp4"), f("x.pdf")]);
  assert.equal(first.files.length, 2);
  assert.equal(first.added, 2);
  assert.equal(first.duplicates, 1);
  assert.equal(first.notVideo, 1);

  const again = mergeFiles(first.files, [f("a.mp4"), f("a.mp4", 200)]);
  assert.equal(again.duplicates, 1, "même fichier déjà présent");
  assert.equal(again.added, 1, "même nom mais autre taille : autre fichier");

  const full = mergeFiles([], [f("1.mp4"), f("2.mp4"), f("3.mp4")], 2);
  assert.equal(full.files.length, 2);
  assert.equal(full.overflow, 1);
});

test("formate les tailles", () => {
  assert.equal(formatBytes(500), "500 octets");
  assert.equal(formatBytes(1536), "1,5 Ko");
  assert.equal(formatBytes(1024 ** 3 * 2.25), "2,3 Go");
});
