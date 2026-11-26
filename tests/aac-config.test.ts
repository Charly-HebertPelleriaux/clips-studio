import assert from "node:assert/strict";
import { test } from "node:test";
import { aacLcConfig } from "../src/lib/video/aac-config";

test("aacLcConfig reconstruit les configurations AAC-LC courantes", () => {
  assert.deepEqual([...aacLcConfig(44100, 2)!], [0x12, 0x10]);
  assert.deepEqual([...aacLcConfig(48000, 2)!], [0x11, 0x90]);
  assert.deepEqual([...aacLcConfig(48000, 1)!], [0x11, 0x88]);
});

test("aacLcConfig refuse une fréquence ou des canaux hors norme", () => {
  assert.equal(aacLcConfig(44000, 2), null);
  assert.equal(aacLcConfig(44100, 0), null);
});
