import { OUTLOOK_URL } from "./microsoft-calendar.server";
import { assertAttachmentTotal, attachmentMimeType } from "./planning-attachments";

export type OutlookFile = { name: string; type: string; dataUrl: string };
const SMALL_FILE_LIMIT = 3 * 1024 * 1024;
const CHUNK_SIZE = 10 * 320 * 1024;

async function checked(response: Response) {
  if (response.ok) return response;
  const body = await response.text();
  console.error(`Microsoft pièces jointes [${response.status}]: ${body}`);
  throw Object.assign(new Error(`Envoi des pièces jointes échoué [${response.status}]: ${body.slice(0, 300)}`), { status: response.status });
}

export function validateOutlookFiles(files: OutlookFile[]) {
  assertAttachmentTotal(files);
  for (const file of files) {
    const base64 = file.dataUrl.split(",")[1] ?? "";
    if (!base64 || base64.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(base64)) throw new Error(`Fichier invalide : ${file.name}`);
    const size = base64.length * 3 / 4 - (base64.endsWith("==") ? 2 : base64.endsWith("=") ? 1 : 0);
    if (attachmentMimeType({ ...file, size }) !== file.type) throw new Error(`Format non autorisé ou fichier trop volumineux (35 Mo cumulés maximum) : ${file.name}`);
  }
}

/** Files are attached before the final invitation update; failures never count as a successful send. */
export async function syncOutlookFiles(eventId: string, files: OutlookFile[], headers: Record<string, string>, request: typeof fetch = fetch) {
  validateOutlookFiles(files);
  const endpoint = `${OUTLOOK_URL}/me/events/${encodeURIComponent(eventId)}/attachments`;
  type StoredFile = { id: string; name: string; size: number; "@odata.type"?: string };
  const stored: StoredFile[] = [];
  let next: string | undefined = `${endpoint}?$select=id,name,size`;
  while (next) {
    const response = await checked(await request(next, { headers }));
    const page = await response.json() as { value?: StoredFile[]; "@odata.nextLink"?: string };
    stored.push(...(page.value ?? []));
    const link = page["@odata.nextLink"];
    // Graph pagination must stay behind the connection gateway.
    next = link ? `${OUTLOOK_URL}${new URL(link).pathname.replace(/^\/v1\.0/, "")}${new URL(link).search}` : undefined;
  }
  const retained = new Set<string>();
  for (const file of files) {
    const base64 = file.dataUrl.split(",")[1] ?? "";
    let unchanged = false;
    for (const old of stored.filter((candidate) => candidate.name === file.name && !retained.has(candidate.id))) {
      const detail = await checked(await request(`${endpoint}/${encodeURIComponent(old.id)}`, { headers }));
      const content = await detail.json() as { contentBytes?: string; contentType?: string };
      if (content.contentBytes === base64 && content.contentType === file.type) {
        retained.add(old.id);
        unchanged = true;
        break;
      }
    }
    if (unchanged) continue;
    const bytes = Uint8Array.from(atob(base64), (char) => char.charCodeAt(0));
    if (bytes.length < SMALL_FILE_LIMIT) {
      await checked(await request(endpoint, { method: "POST", headers, body: JSON.stringify({
        "@odata.type": "#microsoft.graph.fileAttachment", name: file.name, contentType: file.type, contentBytes: base64, isInline: false,
      }) }));
    } else {
      const session = await checked(await request(`${endpoint}/createUploadSession`, { method: "POST", headers, body: JSON.stringify({
        AttachmentItem: { attachmentType: "file", name: file.name, size: bytes.length, contentType: file.type, isInline: false },
      }) }));
      const { uploadUrl } = await session.json() as { uploadUrl?: string };
      if (!uploadUrl) throw new Error("Microsoft n’a pas fourni l’adresse de dépôt du fichier");
      const url = new URL(uploadUrl);
      if (url.protocol !== "https:" || !["outlook.office.com", "outlook.office365.com"].includes(url.hostname)) throw new Error("Adresse de dépôt Microsoft non autorisée");
      // Microsoft requires this preauthenticated URL verbatim, without connector credentials.
      for (let start = 0; start < bytes.length; start += CHUNK_SIZE) {
        const chunk = bytes.slice(start, Math.min(start + CHUNK_SIZE, bytes.length));
        await checked(await request(uploadUrl, { method: "PUT", headers: {
          "Content-Type": "application/octet-stream", "Content-Length": String(chunk.length),
          "Content-Range": `bytes ${start}-${start + chunk.length - 1}/${bytes.length}`,
        }, body: chunk }));
      }
    }
  }
  // Remove obsolete files only after all requested documents were successfully uploaded.
  for (const old of stored) {
    if (retained.has(old.id)) continue;
    await checked(await request(`${endpoint}/${encodeURIComponent(old.id)}`, { method: "DELETE", headers }));
  }
}