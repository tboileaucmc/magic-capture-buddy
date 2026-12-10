import { test } from "node:test";
import assert from "node:assert/strict";
import { plannedLeaveDays, remainingLeaveDays } from "./planning-leave-balance";
import type { Assignment, Category } from "./planning-types";

const categories: Category[] = [
  { id: "conge", label: "Congé", color: "#f59e0b" },
  { id: "chantier", label: "Affaires", color: "#3b82f6" },
];
const leave = (patch: Partial<Assignment>): Assignment => ({
  id: "a", technicianIds: ["t1"], dateISO: "2026-12-14", half: "AM", endHalf: "PM",
  categoryId: "conge", title: "Congé CP", address: "", startTime: "", endTime: "", leaveType: "CP", ...patch,
});

test("un congé CP est décompté du solde CP du technicien, pas du solde RTT", () => {
  const list = [leave({})];
  assert.equal(plannedLeaveDays(list, categories, "t1", "CP"), 1);
  assert.equal(plannedLeaveDays(list, categories, "t1", "RTT"), 0);
  assert.equal(plannedLeaveDays(list, categories, "t2", "CP"), 0);
  assert.equal(remainingLeaveDays(25, 1), 24);
});

test("un RTT est décompté du solde RTT, une demi-journée compte 0,5", () => {
  const list = [leave({ leaveType: "RTT", title: "Congé RTT", endHalf: "AM" })];
  assert.equal(plannedLeaveDays(list, categories, "t1", "RTT"), 0.5);
  assert.equal(remainingLeaveDays(10, 0.5), 9.5);
});

test("week-ends et jours fériés ne sont pas décomptés", () => {
  // Lundi 21/12/2026 au dimanche 27/12/2026 : vendredi 25 férié, samedi et dimanche exclus.
  const list = [leave({ dateISO: "2026-12-21", endDateISO: "2026-12-27" })];
  assert.equal(plannedLeaveDays(list, categories, "t1", "CP"), 4);
});

test("congés exceptionnels, autres rubriques et jours avant la saisie du solde ne comptent pas", () => {
  const list = [
    leave({ id: "x", leaveType: "EXCEPTIONNEL", title: "Congés exceptionnels" }),
    leave({ id: "y", categoryId: "chantier", title: "CP client" }),
    leave({ id: "z", dateISO: "2026-12-07", endDateISO: "2026-12-11" }),
  ];
  assert.equal(plannedLeaveDays(list, categories, "t1", "CP", "2026-12-10"), 2);
});

test("sans nombre saisi dans la fiche, aucun solde restant n'est affiché", () => {
  assert.equal(remainingLeaveDays(null, 3), undefined);
});
