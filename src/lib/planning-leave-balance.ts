import { planningDayKind } from "./planning-day";
import { isLeaveCategory, leaveTypeFromMission } from "./planning-leave";
import { assignmentSlots, type Assignment, type Category } from "./planning-types";

/**
 * Jours de congé planifiés pour un technicien, à déduire du solde saisi dans sa fiche.
 * Une demi-journée compte 0,5 ; week-ends et jours fériés ne sont pas décomptés.
 * Seuls les jours à partir de la date de saisie du solde (sinceISO) comptent.
 */
export function plannedLeaveDays(
  assignments: Assignment[],
  categories: Category[],
  technicianId: string,
  type: "CP" | "RTT",
  sinceISO?: string,
): number {
  const leaveIds = new Set(categories.filter((c) => isLeaveCategory(c.label)).map((c) => c.id));
  // A day is deducted once even when two leave entries overlap.
  const slots = new Set<string>();
  for (const a of assignments) {
    if (!leaveIds.has(a.categoryId) || !a.technicianIds.includes(technicianId)) continue;
    if (leaveTypeFromMission(a) !== type) continue;
    for (const slot of assignmentSlots(a)) {
      if (sinceISO && slot.dateISO < sinceISO) continue;
      const [y = 0, m = 1, d = 1] = slot.dateISO.split("-").map(Number);
      if (planningDayKind(new Date(y, m - 1, d)) !== "weekday") continue;
      slots.add(`${slot.dateISO}|${slot.half}`);
    }
  }
  return slots.size / 2;
}

/** Solde restant ; undefined tant qu'aucun nombre n'est saisi dans la fiche. */
export function remainingLeaveDays(balance: number | null | undefined, planned: number): number | undefined {
  return balance == null ? undefined : balance - planned;
}
