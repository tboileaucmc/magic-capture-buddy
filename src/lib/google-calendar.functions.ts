import { createServerFn } from "@tanstack/react-start";
import { z } from "zod";
import { requireSupabaseAuth } from "@/integrations/supabase/auth-middleware";
import { assertAttachmentTotal, MAX_MISSION_ATTACHMENT_BYTES } from "./planning-attachments";
import { invitationDescription, safeMissionLink } from "./calendar-export";

const GATEWAY_URL = "https://connector-gateway.lovable.dev/google_calendar/calendar/v3";
const occurrenceSchema = z.object({
  seriesId: z.string().min(1).max(200),
  dateISO: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  startTime: z.string().regex(/^\d{2}:\d{2}$/),
});

// Invitations may only reach company mailboxes, whatever the editor's role.
const companyEmail = z.string().trim().email().max(254).regex(/^[^\s@<>,;"]+@cinemeccanica\.fr$/i, "Seules les adresses @cinemeccanica.fr peuvent être invitées");

const schema = z.object({
  id: z.string().min(1).max(200),
  title: z.string().min(1).max(500),
  location: z.string().max(1000),
  // The invitation text is rendered on the server from these raw fields, never accepted as markup.
  details: z.object({
    title: z.string().max(500),
    address: z.string().max(1000),
    notes: z.string().max(6000).optional(),
    link: z.string().max(500).optional().refine((v) => !v || Boolean(safeMissionLink(v)), "Lien utile invalide : utilisez une adresse commençant par https://"),
    teamsUrl: z.string().max(2000).optional(),
    meetUrl: z.string().max(2000).optional(),
    toConfirm: z.boolean().default(false),
    remote: z.boolean().default(false),
  }),
  start: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  end: z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/),
  attendees: z.array(z.union([
    companyEmail.transform((email) => ({ email })),
    z.object({ email: companyEmail, displayName: z.string().max(200) }),
  ])).max(50),
  occurrence: occurrenceSchema.optional(),
  recurrence: z.array(z.string().regex(/^RRULE:FREQ=WEEKLY;BYDAY=(SU|MO|TU|WE|TH|FR|SA)$/)).max(1).default([]),
  meet: z.boolean().default(false),
  teamsMeeting: z.boolean().default(false),
  reminder15: z.boolean().default(false),
  attachments: z
    .array(
      z.object({
        name: z.string().max(300),
        type: z.enum(["image/jpeg", "image/png", "application/pdf", "message/rfc822", "application/vnd.ms-outlook"]),
        // Encoded individual bound; the decoded cumulative limit is checked below.
        dataUrl: z.string().max(Math.ceil((MAX_MISSION_ATTACHMENT_BYTES * 4) / 3) + 200, "Fichier trop volumineux (35 Mo cumulés maximum)").optional(),
        fileId: z.string().uuid().optional(),
        size: z.number().int().nonnegative().optional(),
      }).refine((f) => Boolean(f.dataUrl || f.fileId), "Fichier joint invalide"),
    )
    .max(10)
    .default([]),
});

const DRIVE = "https://connector-gateway.lovable.dev/google_drive";

/** Dépose le fichier dans le Drive du compte planning, le rend lisible par lien, renvoie l'URL. */
export async function uploadToDrive(f: { name: string; type: string; dataUrl: string }, lovableKey: string, driveKey: string) {
  const b64 = f.dataUrl.split(",")[1] ?? "";
  const allowed = ["image/jpeg", "image/png", "application/pdf", "message/rfc822", "application/vnd.ms-outlook"];
  if (!allowed.includes(f.type)) throw new Error("Format de fichier non autorisé");
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  if (bytes.byteLength > MAX_MISSION_ATTACHMENT_BYTES) throw new Error("Fichier trop volumineux (35 Mo cumulés maximum)");
  const boundary = "mission" + Date.now();
  // Marqueur permettant à la purge trimestrielle de ne toucher qu'aux pièces jointes du planning.
  const meta = JSON.stringify({ name: f.name, mimeType: f.type, appProperties: { planningAttachment: "1" } });
  const enc = new TextEncoder();
  const body = new Blob([
    enc.encode(`--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${meta}\r\n--${boundary}\r\nContent-Type: ${f.type}\r\n\r\n`),
    bytes,
    enc.encode(`\r\n--${boundary}--`),
  ]);
  const auth = { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": driveKey };
  const up = await fetch(`${DRIVE}/upload/drive/v3/files?uploadType=multipart&fields=id,webViewLink,mimeType`, {
    method: "POST",
    headers: { ...auth, "Content-Type": `multipart/related; boundary=${boundary}` },
    body,
  });
  if (!up.ok) throw new Error(`Drive [${up.status}]: ${(await up.text()).slice(0, 300)}`);
  const file = (await up.json()) as { id: string; webViewLink: string; mimeType: string };
  const perm = await fetch(`${DRIVE}/drive/v3/files/${file.id}/permissions`, {
    method: "POST",
    headers: { ...auth, "Content-Type": "application/json" },
    body: JSON.stringify({ role: "reader", type: "anyone" }),
  });
  if (!perm.ok) console.error(`Drive permission [${perm.status}]: ${await perm.text()}`);
  return { fileUrl: file.webViewLink, title: f.name, mimeType: file.mimeType };
}

/** True when the mission already lives in Google Calendar (sent before the Microsoft switch). */
async function legacyGoogleEvent(missionId: string, lovableKey: string, calKey: string) {
  const { missionEventId } = await import("./calendar-cancellation.server");
  const res = await fetch(`${GATEWAY_URL}/calendars/primary/events/${missionEventId(missionId)}?fields=status`, { headers: { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": calKey } });
  if (res.status === 404 || res.status === 410) return false;
  if (!res.ok) throw Object.assign(new Error(`Agenda Google [${res.status}]`), { status: res.status });
  return ((await res.json()) as { status?: string }).status !== "cancelled";
}

/** Identifiant Google stable dérivé de l'id de mission (caractères 0-9a-f autorisés). */
export const cancelMissionInCalendar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => z.object({ id: z.string().min(1).max(200), occurrence: occurrenceSchema.optional() }).parse(d))
  .handler(async ({ data, context }) => {
    const { assertCanEditMission } = await import("./roles.server");
    await assertCanEditMission(context.supabase, context.userId, { missionId: data.id });
    if (data.occurrence) {
      const { assertCalendarOccurrence } = await import("./calendar-occurrence-validation.server");
      await assertCalendarOccurrence(context.supabase, context.userId, data.id, data.occurrence);
    }
    const { activeOutlookHeaders, findOutlookEvent, findOutlookOccurrence, cancelOutlookEvent } = await import("./microsoft-calendar.server");
    const outlook = await activeOutlookHeaders();
    if (outlook) {
      const master = await findOutlookEvent(data.occurrence?.seriesId ?? data.id, outlook);
      if (master) {
        const target = data.occurrence ? await findOutlookOccurrence(master, data.occurrence.dateISO, data.occurrence.startTime, outlook) : master;
        await cancelOutlookEvent(target, outlook);
        return { ok: true };
      }
    }
    const lovableKey = process.env.LOVABLE_API_KEY;
    const calendarKey = process.env.GOOGLE_CALENDAR_API_KEY;
    if (!lovableKey || !calendarKey) {
      if (outlook) return { ok: true };
      throw new Error("Agenda non connecté : la mission est conservée");
    }
    // Missions sent before the Microsoft switch stay managed by Google.
    const { cancelCalendarMission } = await import("./calendar-cancellation.server");
    const { calendarOccurrenceId } = await import("./calendar-occurrence.server");
    const instanceId = data.occurrence ? await calendarOccurrenceId(data.occurrence, { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": calendarKey }) : undefined;
    await cancelCalendarMission(data.id, lovableKey, calendarKey, fetch, instanceId);
    return { ok: true };
  });

/** Crée ou remplace l'événement dans l'agenda planning.cinemeccanica@gmail.com et invite les techniciens. */
export const sendMissionToCalendar = createServerFn({ method: "POST" })
  .middleware([requireSupabaseAuth])
  .inputValidator((d: unknown) => {
    const mission = schema.parse(d);
    assertAttachmentTotal(mission.attachments);
    return { ...mission, description: invitationDescription(mission.details, mission.attachments) };
  })
  .handler(async ({ data, context }) => {
    const { assertCanEditMission, assertPlanningAttendees } = await import("./roles.server");
    await assertCanEditMission(context.supabase, context.userId, { attendees: data.attendees.map((guest) => guest.email), missionId: data.id });
    await assertPlanningAttendees(context.supabase, data.attendees.map((guest) => guest.email));
    const { loadAttachmentFiles } = await import("./attachment-files.server");
    const files = await loadAttachmentFiles(context.supabase, data.attachments);
    if (data.occurrence) {
      const { assertCalendarOccurrence } = await import("./calendar-occurrence-validation.server");
      await assertCalendarOccurrence(context.supabase, context.userId, data.id, data.occurrence);
    }
    const lovableKey = process.env.LOVABLE_API_KEY;
    const calKey = process.env.GOOGLE_CALENDAR_API_KEY;
    const { beginInvitationAudit, finishInvitationAudit } = await import("./invitation-audit.server");
    const auditId = await beginInvitationAudit(context.userId, data);
    let providerAccepted = false;
    let providerStatus: number | undefined;
    try {
    const ms = await import("./microsoft-calendar.server");
    const outlook = await ms.activeOutlookHeaders();
    if (outlook) {
      const master = await ms.findOutlookEvent(data.occurrence?.seriesId ?? data.id, outlook);
      const legacy = !master && lovableKey && calKey ? await legacyGoogleEvent(data.occurrence?.seriesId ?? data.id, lovableKey, calKey) : false;
      if (!legacy) {
        const target = master && data.occurrence ? await ms.findOutlookOccurrence(master, data.occurrence.dateISO, data.occurrence.startTime, outlook) : master;
        if (!target && data.occurrence) throw new Error("Réunion introuvable dans l’agenda Microsoft : modification non enregistrée");
        let ev;
        try {
          ev = await ms.upsertOutlookEvent(data, target, files, outlook, Boolean(data.occurrence));
        } catch (e) {
          providerStatus = (e as { status?: number }).status;
          throw e;
        }
        providerAccepted = true;
        await finishInvitationAudit(auditId, "sent", ev.id);
        return { ok: true as const, meetUrl: data.meet ? ev.joinUrl : undefined };
      }
    }
    if (data.teamsMeeting) throw new Error("Création Teams indisponible pour cette mission : utilisez une nouvelle mission Microsoft 365 ou un lien Teams existant.");
    if (!lovableKey || !calKey) throw new Error("Agenda non connecté");
    const headers = {
      Authorization: `Bearer ${lovableKey}`,
      "X-Connection-Api-Key": calKey,
      "Content-Type": "application/json",
    };
    const { missionEventId } = await import("./calendar-cancellation.server");
    const { calendarOccurrenceId } = await import("./calendar-occurrence.server");
    const id = data.occurrence ? await calendarOccurrenceId(data.occurrence, headers) : missionEventId(data.id);
    const driveKey = process.env.GOOGLE_DRIVE_API_KEY;
    const attachments = [];
    if (driveKey) {
      for (const f of files) attachments.push(await uploadToDrive(f, lovableKey, driveKey));
    }
    const body = {
      ...(!data.occurrence ? { id } : {}),
      summary: data.title,
      location: data.location,
      description: data.description,
      start: { dateTime: `${data.start}:00`, timeZone: "Europe/Paris" },
      end: { dateTime: `${data.end}:00`, timeZone: "Europe/Paris" },
      attendees: data.attendees,
      ...(!data.occurrence ? { recurrence: data.recurrence } : {}),
      status: "confirmed",
      colorId: "7",
      transparency: "transparent",
      reminders: { useDefault: false, overrides: data.reminder15 ? [{ method: "popup", minutes: 15 }] : [] },
      attachments,
      ...(data.meet
        ? { conferenceData: { createRequest: { requestId: `meet-${id}`, conferenceSolutionKey: { type: "hangoutsMeet" } } } }
        : {}),
    };
    const base = `${GATEWAY_URL}/calendars/primary/events`;
    let res = await fetch(`${base}/${id}?sendUpdates=all&supportsAttachments=true&conferenceDataVersion=1`, { method: "PATCH", headers, body: JSON.stringify(body) });
    if (res.status === 404 && !data.occurrence) {
      res = await fetch(`${base}?sendUpdates=all&supportsAttachments=true&conferenceDataVersion=1`, { method: "POST", headers, body: JSON.stringify(body) });
    }
    if (!res.ok) {
      providerStatus = res.status;
      const t = await res.text();
      console.error(`Google Calendar [${res.status}]: ${t}`);
      throw new Error(`Envoi agenda échoué [${res.status}]: ${t.slice(0, 300)}`);
    }
    providerAccepted = true;
    await finishInvitationAudit(auditId, "sent", id);
    const ev = (await res.json()) as { hangoutLink?: string };
    return { ok: true as const, meetUrl: data.meet ? ev.hangoutLink : undefined };
    } catch (error) {
      if (!providerAccepted) await finishInvitationAudit(auditId, "failed", undefined, providerStatus ? `L’agenda a refusé l’envoi (HTTP ${providerStatus}).` : "Envoi interrompu avant confirmation de l’agenda.");
      if (!providerAccepted && (providerStatus === 403 || (error instanceof Error && /^Drive \[403\]:/.test(error.message)))) {
        return { ok: false as const, status: 403 as const, error: error instanceof Error ? error.message : "Google a refusé l’envoi (403)" };
      }
      throw error;
    }
  });
