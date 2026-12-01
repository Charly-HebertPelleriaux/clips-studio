import assert from "node:assert/strict";
import { test } from "node:test";
import type { ReactionCue } from "../src/lib/ai/reactions";
import { coverTime } from "../src/lib/video/cover";

const cue = (kind: ReactionCue["kind"], at: number, points: number): ReactionCue => ({
  kind,
  at,
  points,
  silent: false,
  laughter: false,
  afterAction: false,
  afterSpeech: false,
  followed: false,
});

test("couverture : la réaction de visage la plus marquée, sinon 1 s après le début", () => {
  const clip = { start: 100, end: 130 };
  assert.equal(coverTime(clip, [cue("smile", 4, 3), cue("laugh", 12, 7), cue("motion", 2, 9)]), 112, "rire, pas le mouvement");
  assert.equal(coverTime(clip, null), 101);
  assert.equal(coverTime({ start: 0, end: 1.5 }, []), 0.5, "clip très court : au tiers");
  assert.equal(coverTime(clip, [cue("surprise", 40, 5)]), 129.95, "jamais après la fin");
});

test("couverture : jamais dans un passage retiré", () => {
  const clip = {
    start: 10,
    end: 40,
    tighten: { enabled: true, engine: 3, basis: "audio", cuts: [{ start: 10.8, end: 11.6, kind: "silence" }] },
  } as unknown as Parameters<typeof coverTime>[0];
  assert.equal(coverTime(clip, null), 11.6);
});
