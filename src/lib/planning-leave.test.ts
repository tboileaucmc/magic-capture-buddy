import { test } from "node:test";
import assert from "node:assert/strict";
import { isLeaveCategory, leaveTitle, leaveTypeFromMission } from "./planning-leave";

test("la rubrique Congé est reconnue sans accents ni pluriel", () => {
  assert.equal(isLeaveCategory("Congé"), true);
  assert.equal(isLeaveCategory("conges"), true);
  assert.equal(isLeaveCategory("NOC"), false);
  assert.equal(isLeaveCategory("Affaires"), false);
  assert.equal(isLeaveCategory(undefined), false);
});

test("le choix s'écrit Congé CP, Congé RTT ou Congés exceptionnels", () => {
  assert.equal(leaveTitle("CP"), "Congé CP");
  assert.equal(leaveTitle("RTT"), "Congé RTT");
  assert.equal(leaveTitle("EXCEPTIONNEL"), "Congés exceptionnels");
});

test("le choix se relit depuis le champ, puis depuis l'intitulé enregistré", () => {
  assert.equal(leaveTypeFromMission({ leaveType: "RTT", title: "Congé RTT" }), "RTT");
  assert.equal(leaveTypeFromMission({ leaveType: "EXCEPTIONNEL", title: "Congés exceptionnels" }), "EXCEPTIONNEL");
  assert.equal(leaveTypeFromMission({ title: "Congé CP" }), "CP");
  assert.equal(leaveTypeFromMission({ title: "Congé RTT" }), "RTT");
  assert.equal(leaveTypeFromMission({ title: "Congés exceptionnels" }), "EXCEPTIONNEL");
  assert.equal(leaveTypeFromMission({ title: "Congé exceptionnel" }), "EXCEPTIONNEL");
  assert.equal(leaveTypeFromMission({ title: "Maintenance" }), "");
  assert.equal(leaveTypeFromMission({ title: "CPA" }), "");
});
