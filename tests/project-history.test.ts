import { test } from "node:test";
import assert from "node:assert/strict";
import {
  MAX_PROJECTS,
  findMatching,
  groupByRecency,
  removeProject,
  upsertProject,
  type ProjectRecord,
} from "../src/lib/project-history";

const DAY = 24 * 60 * 60 * 1000;
const now = new Date(2026, 10, 9, 15, 0); // lundi 9 novembre 2026, 15 h

function record(id: string, updatedAt: number, extra: Partial<ProjectRecord> = {}): ProjectRecord {
  return {
    id,
    name: `${id}.mp4`,
    size: 1000,
    duration: 60,
    language: "auto",
    defaultAspect: "9:16",
    resolution: "1080p",
    clips: [],
    exportedCount: 0,
    createdAt: updatedAt,
    updatedAt,
    ...extra,
  };
}

test("ajout et mise à jour : le plus récent en premier, sans doublon", () => {
  let list = upsertProject([], record("a", 1));
  list = upsertProject(list, record("b", 2));
  list = upsertProject(list, record("a", 3));
  assert.deepEqual(list.map((p) => p.id), ["a", "b"]);
});

test("l'historique est limité aux projets les plus récents", () => {
  let list: ProjectRecord[] = [];
  for (let i = 0; i < MAX_PROJECTS + 5; i++) list = upsertProject(list, record(`p${i}`, i));
  assert.equal(list.length, MAX_PROJECTS);
  assert.equal(list[0].id, `p${MAX_PROJECTS + 4}`);
  assert.ok(!list.some((p) => p.id === "p0"));
});

test("suppression d'un projet", () => {
  const list = [record("a", 2), record("b", 1)];
  assert.deepEqual(removeProject(list, "a").map((p) => p.id), ["b"]);
});

test("un fichier est reconnu par son nom, sa taille et sa durée", () => {
  const list = [record("a", 1, { name: "interview.mp4", size: 5000, duration: 3600 })];
  assert.equal(findMatching(list, { name: "interview.mp4", size: 5000 }, 3600.4)?.id, "a");
  assert.equal(findMatching(list, { name: "interview.mp4", size: 5001 }, 3600), null);
  assert.equal(findMatching(list, { name: "autre.mp4", size: 5000 }, 3600), null);
  assert.equal(findMatching(list, { name: "interview.mp4", size: 5000 }, 3700), null);
});

test("regroupement par période", () => {
  const list = [
    record("aujourdhui", now.getTime() - 2 * 60 * 60 * 1000),
    record("hier", now.getTime() - DAY),
    record("semaine", now.getTime() - 4 * DAY),
    record("mois", now.getTime() - 20 * DAY),
    record("ancien", now.getTime() - 90 * DAY),
  ];
  const groups = groupByRecency(list, now);
  assert.deepEqual(
    groups.map((g) => [g.label, g.items.map((p) => p.id)]),
    [
      ["Aujourd'hui", ["aujourdhui"]],
      ["Hier", ["hier"]],
      ["7 derniers jours", ["semaine"]],
      ["30 derniers jours", ["mois"]],
      ["Plus ancien", ["ancien"]],
    ],
  );
});

test("les périodes vides ne sont pas affichées", () => {
  const groups = groupByRecency([record("x", now.getTime() - 3 * DAY)], now);
  assert.deepEqual(groups.map((g) => g.label), ["7 derniers jours"]);
});

test("historique sur le compte : un projet fait l'aller-retour vers la base sans rien perdre", async () => {
  const { toRow, fromRow } = await import("../src/lib/cloud-projects-mapping");
  const record = {
    id: "ab12cd34",
    name: "interview.mp4",
    size: 123456789,
    duration: 3600.5,
    language: "auto" as const,
    defaultAspect: "9:16" as const,
    resolution: "720p" as const,
    clips: [{ id: "c1", start: 10, end: 40, aspect: "9:16" as const, framing: { mode: "manual" as const, x: 0.3, y: 0.5 } }],
    exportedCount: 2,
    createdAt: Date.parse("2026-11-09T08:00:00.000Z"),
    updatedAt: Date.parse("2026-11-09T09:30:00.000Z"),
  };
  const row = toRow(record);
  assert.equal(row.updated_at, "2026-11-09T09:30:00.000Z");
  assert.deepEqual(fromRow(JSON.parse(JSON.stringify(row))), record);
  // Ligne incomplète (ancienne version) : valeurs par défaut sûres.
  const partial = fromRow({ ...row, data: {} });
  assert.deepEqual(partial.clips, []);
  assert.equal(partial.defaultAspect, "9:16");
});

test("renommer un projet : nom affiché propre, retour au nom du fichier si vide", async () => {
  const { cleanTitle, projectTitle } = await import("../src/lib/project-history");
  assert.equal(cleanTitle("  Interview   Discord  ", "video.mp4"), "Interview Discord");
  assert.equal(cleanTitle("", "video.mp4"), undefined);
  assert.equal(cleanTitle("   ", "video.mp4"), undefined);
  assert.equal(cleanTitle("video.mp4", "video.mp4"), undefined);
  assert.equal(cleanTitle("x".repeat(200), "video.mp4")?.length, 120);
  assert.equal(projectTitle({ name: "video.mp4" }), "video.mp4");
  assert.equal(projectTitle({ name: "video.mp4", title: "Mon podcast" }), "Mon podcast");
  const { toRow, fromRow } = await import("../src/lib/cloud-projects-mapping");
  const base = fromRow({ ...toRow({ id: "a", name: "v.mp4", title: "Mon podcast", size: 1, duration: 2, language: "auto", defaultAspect: "9:16", resolution: "1080p", clips: [], exportedCount: 0, createdAt: 0, updatedAt: 0 }) });
  assert.equal(base.title, "Mon podcast"); // le nom choisi fait l'aller-retour vers le compte
});

test("Performances : seuls les clips exportés sont proposés", async () => {
  const { exportedClips, mergeIds } = await import("../src/lib/project-history");
  const { toRow, fromRow } = await import("../src/lib/cloud-projects-mapping");
  const clips = ["c1", "c2", "c3"].map((id) => ({ id }) as ProjectRecord["clips"][number]);
  assert.deepEqual(mergeIds(["c2"], "c1,c2"), ["c2", "c1"]);
  assert.deepEqual(mergeIds(undefined, ""), []);
  const p = record("a", 1, { clips, exportedCount: 1, exportedClipIds: ["c2"] });
  assert.deepEqual(exportedClips(p).map((c) => c.id), ["c2"]);
  assert.deepEqual(fromRow(toRow(p)).exportedClipIds, ["c2"]); // la liste fait l'aller-retour vers le compte
  // Anciens projets sans liste : tous les clips si tout a été exporté, sinon aucun.
  assert.equal(exportedClips(record("b", 1, { clips, exportedCount: 3 })).length, 3);
  assert.equal(exportedClips(record("c", 1, { clips, exportedCount: 1 })).length, 0);
});
