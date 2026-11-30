import type { SupabaseClient } from "@supabase/supabase-js";
import { assertAttachmentTotal } from "./planning-attachments";

type InFile = { name: string; type: string; dataUrl?: string; fileId?: string; size?: number };
type OutFile = { name: string; type: string; dataUrl: string };

/** Load stored attachment contents with the caller's session (RLS applies). */
export async function loadAttachmentFiles(supabase: SupabaseClient<any>, files: readonly InFile[]): Promise<(InFile & OutFile)[]> {
  const ids = files.filter((f) => !f.dataUrl && f.fileId).map((f) => f.fileId!);
  const byId = new Map<string, string>();
  if (ids.length) {
    const { data, error } = await supabase.from("mission_attachment_files").select("id, data").in("id", ids);
    if (error) throw new Error("Pièces jointes illisibles : réessayez");
    for (const row of data ?? []) byId.set(row.id as string, row.data as string);
  }
  const out = files.map((f) => {
    const dataUrl = f.dataUrl || (f.fileId ? byId.get(f.fileId) : undefined);
    if (!dataUrl) throw new Error(`Pièce jointe introuvable : ${f.name}`);
    return { ...f, dataUrl };
  });
  assertAttachmentTotal(out);
  return out;
}
