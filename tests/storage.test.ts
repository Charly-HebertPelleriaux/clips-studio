import assert from "node:assert/strict";
import { test } from "node:test";
import { cachePlan, CACHE_RULES } from "../src/lib/storage/transcripts";

const DAY = 24 * 3600 * 1000;
const NOW = Date.UTC(2026, 10, 14);

test("cache : les montages d'une ancienne version du moteur sont retirés, ceux du moteur actuel gardés", () => {
  const plan = cachePlan(
    [
      { key: "montage|v14|a.mp4|100|0.00|30.00", savedAt: NOW - DAY },
      { key: "montage|v15|a.mp4|100|0.00|30.00", savedAt: NOW - DAY },
      { key: "montage|v3|b.mp4|100|0.00|30.00|high", savedAt: null },
    ],
    NOW,
    15,
  );
  assert.deepEqual(plan.remove.sort(), ["montage|v14|a.mp4|100|0.00|30.00", "montage|v3|b.mp4|100|0.00|30.00|high"].sort());
  assert.deepEqual(plan.stamp, []);
});

test("cache : expiration après la dernière utilisation (montage 30 j, transcription 120 j)", () => {
  const plan = cachePlan(
    [
      { key: "montage|v15|a.mp4|1|0.00|30.00", savedAt: NOW - 31 * DAY },
      { key: "montage|v15|a.mp4|1|30.00|60.00", savedAt: NOW - 29 * DAY },
      { key: "a.mp4|1|600", savedAt: NOW - 121 * DAY },
      { key: "a.mp4|1|600|moments", savedAt: NOW - 119 * DAY },
    ],
    NOW,
    15,
  );
  assert.deepEqual(plan.remove.sort(), ["a.mp4|1|600", "montage|v15|a.mp4|1|0.00|30.00"].sort());
});

test("cache : une valeur gardée avant les dates n'est pas retirée, elle est datée d'aujourd'hui", () => {
  const plan = cachePlan([{ key: "a.mp4|1|600", savedAt: null }, { key: "montage|v15|a.mp4|1|0.00|30.00", savedAt: null }], NOW, 15);
  assert.deepEqual(plan.remove, []);
  assert.deepEqual(plan.stamp.sort(), ["a.mp4|1|600", "montage|v15|a.mp4|1|0.00|30.00"].sort());
});

test("cache : au-delà du maximum, les montages partent avant les transcriptions, du plus ancien au plus récent", () => {
  const rules = { ...CACHE_RULES, maxEntries: 3 };
  const plan = cachePlan(
    [
      { key: "t1", savedAt: NOW - 10 * DAY },
      { key: "t2", savedAt: NOW - 9 * DAY },
      { key: "montage|v15|x|1|0.00|1.00", savedAt: NOW - 1 * DAY },
      { key: "montage|v15|x|1|1.00|2.00", savedAt: NOW - 2 * DAY },
      { key: "t3", savedAt: NOW - 8 * DAY },
    ],
    NOW,
    15,
    rules,
  );
  // 5 entrées pour 3 places : les deux montages partent, toutes les transcriptions restent.
  assert.deepEqual(plan.remove.sort(), ["montage|v15|x|1|0.00|1.00", "montage|v15|x|1|1.00|2.00"].sort());
});

test("cache : rien à faire quand tout est récent et sous le maximum", () => {
  const plan = cachePlan([{ key: "a|1|2", savedAt: NOW }, { key: "montage|v15|a|1|0.00|1.00", savedAt: NOW }], NOW, 15);
  assert.deepEqual(plan, { remove: [], stamp: [] });
});

test("cache : recherches IA gardées 60 jours, et parties avant les transcriptions au-delà du maximum", () => {
  const aged = cachePlan(
    [
      { key: "ai-search|v1|fr|a.mp4|1|600|1:2|prix", savedAt: NOW - 61 * DAY },
      { key: "ai-search|v1|fr|a.mp4|1|600|1:2|rires", savedAt: NOW - 59 * DAY },
    ],
    NOW,
    15,
  );
  assert.deepEqual(aged.remove, ["ai-search|v1|fr|a.mp4|1|600|1:2|prix"]);
  const full = cachePlan(
    [
      { key: "t1", savedAt: NOW - 10 * DAY },
      { key: "ai-search|v1|fr|x|1:2|a", savedAt: NOW - 1 * DAY },
      { key: "montage|v15|x|1|0.00|1.00", savedAt: NOW - 1 * DAY },
      { key: "t2", savedAt: NOW - 9 * DAY },
    ],
    NOW,
    15,
    { ...CACHE_RULES, maxEntries: 2 },
  );
  assert.deepEqual(full.remove.sort(), ["ai-search|v1|fr|x|1:2|a", "montage|v15|x|1|0.00|1.00"].sort());
});
