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
