import type { Assignment, Category, Technician } from "./planning-types";
import type { Role } from "./use-role";

export type MissionSearchEntry = { mission: Assignment; technicians: string; category: string; text: string };

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLocaleLowerCase("fr-FR").trim();
}

export function indexPlanningMissions(assignments: Assignment[], technicians: Technician[], categories: Category[]): MissionSearchEntry[] {
  const names = new Map(technicians.map((t) => [t.id, t.name]));
  const labels = new Map(categories.map((c) => [c.id, c.label]));
  return assignments.map((mission) => {
    const technicians = mission.technicianIds.map((id) => names.get(id) ?? id).join(", ");
    const category = labels.get(mission.categoryId) ?? mission.categoryId;
    const dates = [mission.dateISO, mission.endDateISO ?? mission.dateISO];
    const frenchDates = dates.map((date) => date.split("-").reverse().join("/"));
    return { mission, technicians, category, text: normalize([mission.title, mission.address, technicians, category, ...dates, ...frenchDates].join(" ")) };
  }).sort((a, b) => b.mission.dateISO.localeCompare(a.mission.dateISO) || a.mission.startTime.localeCompare(b.mission.startTime) || a.mission.id.localeCompare(b.mission.id));
}

/** UI-only search over the already authorized shared planning; no extra data is fetched. */
export function searchPlanningMissions(index: MissionSearchEntry[], query: string, role: Role | null): MissionSearchEntry[] {
  if (role !== "admin") return [];
  const terms = normalize(query).split(/\s+/).filter(Boolean);
  if (terms.length === 0) return [];
  return index.filter((entry) => terms.every((term) => entry.text.includes(term)));
}