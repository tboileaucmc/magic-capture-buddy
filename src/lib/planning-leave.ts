/** Congé : l'intitulé laisse place au choix CP ou RTT. */
export type LeaveType = "CP" | "RTT";

function normalize(value: string): string {
  return value.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toUpperCase();
}

/** La rubrique Congé (toutes orthographes) remplace l'intitulé par un choix CP / RTT. */
export function isLeaveCategory(label?: string): boolean {
  const normalized = normalize(label ?? "");
  return normalized === "CONGE" || normalized === "CONGES";
}

/** Intitulé écrit dans le planning, l'invitation et le PDF. */
export function leaveTitle(type: LeaveType): string {
  return `Congé ${type}`;
}

/** Relit le choix : champ récent, sinon intitulé déjà enregistré. */
export function leaveTypeFromMission(mission: { leaveType?: string; title?: string }): LeaveType | "" {
  if (mission.leaveType === "CP" || mission.leaveType === "RTT") return mission.leaveType;
  const title = normalize(mission.title ?? "");
  if (/\bRTT\b/.test(title)) return "RTT";
  if (/\bCP\b/.test(title)) return "CP";
  return "";
}
