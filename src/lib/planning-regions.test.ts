import { test } from "node:test";
import assert from "node:assert/strict";
import { filterPlanningTechnicians, technicianSection, insertPlanningTechnician, type TechnicianGroup } from "./planning-regions";

const technicians = [
  { name: "VANDENDRIESCH Alain" },
  { name: "GERNIGON Éric" },
  { name: "Ouest collègue" },
  { name: "CUNHA Victor" },
  { name: "Est collègue" },
  { name: "DAVID Michael" },
  { name: "Paris collègue" },
  { name: "BRABANT François" },
  { name: "CARAYON Hugo" },
  { name: "Nabil" },
  { name: "Amaury" },
];

test("region filters start at their named technician and stop at the next divider", () => {
  assert.deepEqual(filterPlanningTechnicians(technicians, "west"), technicians.slice(1, 3));
  assert.deepEqual(filterPlanningTechnicians(technicians, "east"), technicians.slice(3, 5));
  assert.deepEqual(filterPlanningTechnicians(technicians, "paris"), technicians.slice(5, 7));
});

test("support includes all four technicians, and all restores even ungrouped technicians", () => {
  assert.deepEqual(filterPlanningTechnicians(technicians, "support"), technicians.slice(7));
  assert.deepEqual(filterPlanningTechnicians(technicians, "all"), technicians);
});

test("accented and alternate first names preserve the existing boundaries", () => {
  assert.equal(technicianSection("Éric Gernigon"), "west");
  assert.equal(technicianSection("Mickaël David"), "paris");
  assert.deepEqual(filterPlanningTechnicians([], "support"), []);
});

for (const group of ["bureau", "west", "east", "paris", "support"] as const satisfies readonly TechnicianGroup[]) {
  test(`a new technician is placed at the end of the selected ${group} section`, () => {
    const added = { name: "Nouveau technicien" };
    const updated = insertPlanningTechnician(technicians, added, group);
    const members = filterPlanningTechnicians(updated, group);
    assert.equal(members.at(-1), added);
    assert.deepEqual(updated.filter((t) => t !== added), technicians);
    for (const other of ["bureau", "west", "east", "paris", "support"] as const) {
      if (other !== group) assert.deepEqual(filterPlanningTechnicians(updated, other), filterPlanningTechnicians(technicians, other));
    }
  });
}

test("successive additions preserve both technicians in the selected region", () => {
  const first = { name: "Premier ajout" };
  const second = { name: "Deuxième ajout" };
  const updated = insertPlanningTechnician(insertPlanningTechnician(technicians, first, "west"), second, "west");
  assert.deepEqual(filterPlanningTechnicians(updated, "west").slice(-2), [first, second]);
});

test("a missing section is rejected instead of putting the technician in support", () => {
  assert.throws(() => insertPlanningTechnician([{ name: "BRABANT François" }], { name: "Nouveau" }, "east"), /introuvable/);
});