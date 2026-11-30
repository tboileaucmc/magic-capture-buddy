import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { indexPlanningMissions, searchPlanningMissions } from "./planning-search";
import type { Assignment } from "./planning-types";

const base: Assignment = { id: "past", title: "Maintenance Saint Aignan", address: "Cinéma de Saint-Aignan", categoryId: "maintenance", technicianIds: ["thomas"], dateISO: "2026-11-07", endDateISO: "2026-11-08", half: "AM", startTime: "08:00", endTime: "11:00" };
const future = { ...base, id: "future", dateISO: "2026-12-07", endDateISO: "2026-12-08" };
const index = indexPlanningMissions([base, future], [{ id: "thomas", name: "Thomas Boileau", email: "test@example.org" }], [{ id: "maintenance", label: "Maintenance", color: "" }]);

describe("recherche des missions du planning", () => {
  it("autorise la recherche aux super administrateurs", () => {
    assert.deepEqual(searchPlanningMissions(index, "saint aignan", "admin").map((r) => r.mission.id), ["future", "past"]);
  });
  for (const role of ["editor", "support_editor", "viewer", null] as const) {
    it(`ne fournit pas de résultats au niveau ${role}`, () => {
      assert.deepEqual(searchPlanningMissions(index, "Saint Aignan", role), []);
    });
  }
  it("retrouve les missions hors de la semaine affichée par technicien, catégorie et date", () => {
    assert.deepEqual(searchPlanningMissions(index, "BOILEAU maintenance 08/12/2026", "admin").map((r) => r.mission.id), ["future"]);
  });
  it("ignore les accents et la casse des adresses", () => {
    assert.equal(searchPlanningMissions(index, "CINEMA saint-aignan", "admin").length, 2);
  });
  it("ne recherche ni pièces jointes ni adresses e-mail", () => {
    assert.deepEqual(searchPlanningMissions(index, "test@example.org", "admin"), []);
    const attached = indexPlanningMissions([{ ...base, attachments: [{ name: "confidentiel", type: "", dataUrl: "secret-document" }] }], [], []);
    assert.deepEqual(searchPlanningMissions(attached, "secret-document", "admin"), []);
  });
  it("ne renvoie rien pour une recherche vide ou sans correspondance", () => {
    assert.deepEqual(searchPlanningMissions(index, "  ", "admin"), []);
    assert.deepEqual(searchPlanningMissions(index, "introuvable", "admin"), []);
  });
});