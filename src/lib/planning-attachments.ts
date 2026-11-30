export const ATTACHMENT_ACCEPT = "image/jpeg,image/png,application/pdf,.eml,.msg";
export const MAX_MISSION_ATTACHMENT_BYTES = 35 * 1024 * 1024;
export const ATTACHMENT_LIMIT_MESSAGE = "Les pièces jointes dépassent 35 Mo cumulés par mission";

/** Compute decoded bytes without allocating a copy of the file. */
export function attachmentDataSize(dataUrl: string): number {
  const comma = dataUrl.indexOf(",");
  if (comma < 0 || !dataUrl.slice(0, comma).endsWith(";base64")) throw new Error("Fichier joint invalide");
  const length = dataUrl.length - comma - 1;
  if (length === 0 || length % 4 !== 0) throw new Error("Fichier joint invalide");
  return length * 3 / 4 - (dataUrl.endsWith("==") ? 2 : dataUrl.endsWith("=") ? 1 : 0);
}

type SizedFile = { dataUrl?: string; size?: number };

export function attachmentTotalSize(files: readonly SizedFile[]): number {
  return files.reduce((total, file) => total + (file.dataUrl ? attachmentDataSize(file.dataUrl) : file.size ?? 0), 0);
}

export function assertAttachmentTotal(files: readonly SizedFile[]): void {
  if (attachmentTotalSize(files) > MAX_MISSION_ATTACHMENT_BYTES) throw new Error(ATTACHMENT_LIMIT_MESSAGE);
}

export function attachmentMimeType(file: { name: string; type: string; size: number }): string | undefined {
  if (file.size > MAX_MISSION_ATTACHMENT_BYTES) return undefined;
  if (/\.eml$/i.test(file.name)) return "message/rfc822";
  if (/\.msg$/i.test(file.name)) return "application/vnd.ms-outlook";
  return /^(image\/jpeg|image\/png|application\/pdf)$/.test(file.type) ? file.type : undefined;
}