export const OUTLOOK_URL = "https://connector-gateway.lovable.dev/microsoft_outlook";
/** Tags each Outlook event with its planning mission ID so updates and cancellations find it again. */
export const MISSION_PROP = "String {7d3c1f52-5b8e-4a61-9c2f-2f4c1a9e6b10} Name planningMissionId";
const DAYS = { SU: "sunday", MO: "monday", TU: "tuesday", WE: "wednesday", TH: "thursday", FR: "friday", SA: "saturday" } as const;

export type OutlookMission = {
  id: string; title: string; location: string; description: string; start: string; end: string;
  attendees: { email: string; displayName?: string }[]; recurrence: string[]; meet: boolean; reminder15: boolean;
};

export function outlookHeaders(lovableKey: string, outlookKey: string) {
  return { Authorization: `Bearer ${lovableKey}`, "X-Connection-Api-Key": outlookKey, "Content-Type": "application/json" };
}

async function fail(res: Response, label: string): Promise<never> {
  const t = await res.text();
  console.error(`Microsoft ${label} [${res.status}]: ${t}`);
  throw Object.assign(new Error(`${label} échoué [${res.status}]: ${t.slice(0, 300)}`), { status: res.status });
}

/** Master (or single) Outlook event carrying this mission ID, if any. */
export async function findOutlookEvent(missionId: string, headers: Record<string, string>, request: typeof fetch = fetch) {
  const q = new URLSearchParams({
    $filter: `singleValueExtendedProperties/Any(ep: ep/id eq '${MISSION_PROP}' and ep/value eq '${missionId.replace(/'/g, "''")}')`,
    $select: "id,type,isCancelled",
  });
  const res = await request(`${OUTLOOK_URL}/me/events?${q}`, { headers });
  if (!res.ok) await fail(res, "Recherche agenda");
  const page = (await res.json()) as { value?: { id: string; type?: string; isCancelled?: boolean }[] };
  return page.value?.find((e) => !e.isCancelled && e.type !== "occurrence" && e.type !== "exception")?.id;
}

function parisOffset(dateISO: string) {
  const v = new Intl.DateTimeFormat("en", { timeZone: "Europe/Paris", timeZoneName: "longOffset" }).formatToParts(new Date(`${dateISO}T12:00:00Z`)).find((p) => p.type === "timeZoneName")?.value;
  return v?.replace("GMT", "") || "+00:00";
}

/** Instance of a weekly series by its original Paris wall-clock start. */
export async function findOutlookOccurrence(masterId: string, dateISO: string, startTime: string, headers: Record<string, string>, request: typeof fetch = fetch) {
  const off = parisOffset(dateISO);
  const q = new URLSearchParams({ startDateTime: `${dateISO}T00:00:00${off}`, endDateTime: `${dateISO}T23:59:59${off}`, $select: "id,originalStart" });
  const res = await request(`${OUTLOOK_URL}/me/events/${masterId}/instances?${q}`, { headers });
  if (!res.ok) await fail(res, "Recherche réunion");
  const page = (await res.json()) as { value?: { id: string; originalStart?: string }[] };
  const fmt = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Paris", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  const hit = page.value?.find((e) => e.originalStart && fmt.format(new Date(e.originalStart.endsWith("Z") ? e.originalStart : `${e.originalStart}Z`)) === startTime);
  if (!hit) throw new Error("Réunion introuvable dans l’agenda Microsoft : modification non enregistrée");
  return hit.id;
}

export function outlookEventBody(m: OutlookMission, links: { title: string; fileUrl: string }[], withIdentity: boolean) {
  const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
  const docs = links.length ? `<br><br>📎 ${links.map((l) => `<a href="${esc(l.fileUrl)}">${esc(l.title)}</a>`).join(" · ")}` : "";
  const rule = withIdentity ? m.recurrence[0]?.match(/BYDAY=(\w\w)$/)?.[1] as keyof typeof DAYS | undefined : undefined;
  return {
    subject: m.title,
    body: { contentType: "HTML", content: m.description + docs },
    start: { dateTime: `${m.start}:00`, timeZone: "Europe/Paris" },
    end: { dateTime: `${m.end}:00`, timeZone: "Europe/Paris" },
    location: { displayName: m.location },
    attendees: m.attendees.map((a) => ({ type: "required", emailAddress: { address: a.email, ...(a.displayName ? { name: a.displayName } : {}) } })),
    showAs: "free",
    isReminderOn: m.reminder15,
    ...(m.reminder15 ? { reminderMinutesBeforeStart: 15 } : {}),
    ...(m.meet ? { isOnlineMeeting: true, onlineMeetingProvider: "teamsForBusiness" } : {}),
    ...(rule ? { recurrence: { pattern: { type: "weekly", interval: 1, daysOfWeek: [DAYS[rule]], firstDayOfWeek: "monday" }, range: { type: "noEnd", startDate: m.start.slice(0, 10) } } } : {}),
    ...(withIdentity ? { singleValueExtendedProperties: [{ id: MISSION_PROP, value: m.id }] } : {}),
  };
}

/** Create or update; Outlook emails attendees itself. */
export async function assertTeamsAvailable(headers: Record<string, string>, request: typeof fetch = fetch) {
  const res = await request(`${OUTLOOK_URL}/me/calendar?$select=allowedOnlineMeetingProviders`, { headers });
  if (!res.ok) await fail(res, "Vérification Teams");
  const calendar = await res.json() as { allowedOnlineMeetingProviders?: string[] };
  if (!calendar.allowedOnlineMeetingProviders?.includes("teamsForBusiness")) {
    throw new Error(`Teams n’est pas activé pour ${OUTLOOK_SENDER}. Demandez à votre administrateur Microsoft 365 d’activer Teams pour cette boîte, ou utilisez un lien Teams existant. Aucune invitation n’a été envoyée.`);
  }
}

export async function upsertOutlookEvent(m: OutlookMission, existingId: string | undefined, files: import("./microsoft-attachments.server").OutlookFile[], headers: Record<string, string>, isOccurrence: boolean, request: typeof fetch = fetch) {
  const { syncOutlookFiles, validateOutlookFiles } = await import("./microsoft-attachments.server");
  validateOutlookFiles(files);
  if (m.meet) await assertTeamsAvailable(headers, request);
  const body = outlookEventBody(m, [], !isOccurrence);
  let eventId = existingId;
  if (!eventId) {
    // Create without guests: no invitation goes out until every file is attached.
    const draft = await request(`${OUTLOOK_URL}/me/events`, { method: "POST", headers, body: JSON.stringify({ ...body, attendees: [] }) });
    if (!draft.ok) await fail(draft, "Préparation agenda");
    eventId = ((await draft.json()) as { id: string }).id;
  }
  await syncOutlookFiles(eventId, files, headers, request);
  const res = await request(`${OUTLOOK_URL}/me/events/${encodeURIComponent(eventId)}`, { method: "PATCH", headers, body: JSON.stringify(body) });
  if (!res.ok) await fail(res, "Envoi agenda");
  const ev = (await res.json()) as { id: string; onlineMeeting?: { joinUrl?: string } };
  return { id: ev.id, joinUrl: ev.onlineMeeting?.joinUrl };
}

/** Clears the reminder silently, then cancels so every attendee receives a cancellation. */
export async function cancelOutlookEvent(eventId: string, headers: Record<string, string>, request: typeof fetch = fetch) {
  const cleared = await request(`${OUTLOOK_URL}/me/events/${eventId}`, { method: "PATCH", headers, body: JSON.stringify({ isReminderOn: false }) });
  if (cleared.status === 404) return;
  if (!cleared.ok) throw new Error(`Suppression du rappel échouée [${cleared.status}] : la mission est conservée pour réessayer`);
  const res = await request(`${OUTLOOK_URL}/me/events/${eventId}/cancel`, { method: "POST", headers, body: JSON.stringify({ comment: "Mission annulée" }) });
  if (res.ok || res.status === 404) return;
  await fail(res, "Annulation agenda");
}

/** Dedicated Microsoft 365 sender; empty keeps Google active. Outlook activates only when the linked mailbox matches. */
export const OUTLOOK_SENDER = "noreply@cinemeccanica.fr";

/** Every linked Microsoft mailbox, in a stable order. */
function outlookKeys() {
  return Object.keys(process.env)
    .filter((name) => /^MICROSOFT_OUTLOOK_API_KEY(_\d+)?$/.test(name))
    .sort((a, b) => a.length - b.length || a.localeCompare(b))
    .map((name) => process.env[name])
    .filter((key): key is string => Boolean(key));
}

const mailboxOf = new Map<string, string>();
/** The mailbox whose owner is the sender; mailboxes already answered are never asked twice. */
export async function pickOutlookKey(keys: string[], sender: string, headersFor: (key: string) => Record<string, string>, request: typeof fetch = fetch) {
  for (const key of keys) {
    const known = mailboxOf.get(key);
    if (known !== undefined) {
      if (known === sender.toLowerCase()) return key;
      continue;
    }
    const res = await request(`${OUTLOOK_URL}/me/calendar?$select=owner`, { headers: headersFor(key) });
    if (!res.ok) continue;
    const cal = (await res.json()) as { owner?: { address?: string } };
    mailboxOf.set(key, (cal.owner?.address || "").toLowerCase());
    if (mailboxOf.get(key) === sender.toLowerCase()) return key;
  }
  return undefined;
}

let resolved: string | undefined;
/** Headers for the dedicated mailbox, or undefined when Microsoft sending is not active yet. */
export async function activeOutlookHeaders(request: typeof fetch = fetch) {
  const lovableKey = process.env["LOVABLE_API_KEY"];
  if (!OUTLOOK_SENDER || !lovableKey) return undefined;
  const keys = outlookKeys();
  if (!keys.length) return undefined;
  if (resolved && keys.includes(resolved)) return outlookHeaders(lovableKey, resolved);
  const key = await pickOutlookKey(keys, OUTLOOK_SENDER, (k) => outlookHeaders(lovableKey, k), request);
  if (!key) return undefined;
  resolved = key;
  return outlookHeaders(lovableKey, key);
}

/** Sends the weekly PDF from the dedicated mailbox, recipients in Bcc. */
export async function sendOutlookMail(headers: Record<string, string>, subject: string, html: string, recipients: string[], files: { name: string; base64: string }[], request: typeof fetch = fetch) {
  const res = await request(`${OUTLOOK_URL}/me/sendMail`, {
    method: "POST", headers,
    body: JSON.stringify({
      message: {
        subject, body: { contentType: "HTML", content: html },
        toRecipients: [{ emailAddress: { address: OUTLOOK_SENDER } }],
        bccRecipients: recipients.map((address) => ({ emailAddress: { address } })),
        attachments: files.map((f) => ({ "@odata.type": "#microsoft.graph.fileAttachment", name: f.name, contentType: "application/pdf", contentBytes: f.base64 })),
      },
      saveToSentItems: true,
    }),
  });
  if (!res.ok) await fail(res, "Envoi");
}
