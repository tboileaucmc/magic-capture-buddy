export const PLANNING_GROUPS = {
  all: "Toutes les équipes",
  bureau: "Bureau",
  west: "Région Ouest",
  east: "Région Est",
  paris: "Région Parisienne",
  support: "Support",
} as const;

export type PlanningGroup = keyof typeof PLANNING_GROUPS;
export type TechnicianGroup = Exclude<PlanningGroup, "all">;

export function technicianSection(name: string): Exclude<PlanningGroup, "all"> | null {
  const normalized = name.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toUpperCase();
  if (normalized.includes("BOILEAU") && normalized.includes("THOMAS")) return "bureau";
  if (normalized.includes("GERNIGON") && normalized.includes("ERIC")) return "west";
  if (normalized.includes("CUNHA") && normalized.includes("VICTOR")) return "east";
  if (normalized.includes("DAVID") && (normalized.includes("MICHAEL") || normalized.includes("MICKAEL"))) return "paris";
  if (normalized.includes("BRABANT")) return "support";
  return null;
}

/** Groups follow the existing ordered section dividers, without changing planning data. */
export function filterPlanningTechnicians<T extends { name: string }>(technicians: T[], group: PlanningGroup): T[] {
  if (group === "all") return technicians;
  let current: TechnicianGroup = "bureau";
  return technicians.filter((technician) => {
    current = technicianSection(technician.name) ?? current;
    return current === group;
  });
}

/** Insert into the latest ordered section, preserving the support boundary used by database permissions. */
export function insertPlanningTechnician<T extends { name: string }>(technicians: T[], technician: T, group: TechnicianGroup): T[] {
  let current: TechnicianGroup = "bureau";
  let insertion = group === "bureau" ? 0 : -1;
  for (const [index, existing] of technicians.entries()) {
    current = technicianSection(existing.name) ?? current;
    if (current === group) insertion = index + 1;
  }
  if (insertion < 0) throw new Error(`La section ${PLANNING_GROUPS[group]} est introuvable dans le planning.`);
  return [...technicians.slice(0, insertion), technician, ...technicians.slice(insertion)];
}