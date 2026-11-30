import { supabase } from "@/integrations/supabase/client";
import { attachmentDataSize } from "./planning-attachments";
import type { Attachment } from "./planning-types";

/** Move inline file contents out of the shared planning row; returns lightweight references. */
export async function storeAttachmentFiles(files: readonly Attachment[] | undefined): Promise<Attachment[] | undefined> {
  if (!files) return files;
  return Promise.all(files.map(async (f) => {
    if (!f.dataUrl) return f;
    const { data, error } = await supabase.from("mission_attachment_files").insert({ data: f.dataUrl }).select("id").single();
    if (error || !data) throw new Error(`Enregistrement impossible : ${f.name}`);
    return { name: f.name, type: f.type, fileId: data.id, size: attachmentDataSize(f.dataUrl) };
  }));
}

export async function loadAttachmentData(file: Attachment): Promise<string> {
  if (file.dataUrl) return file.dataUrl;
  if (!file.fileId) throw new Error("Pièce jointe introuvable");
  const { data, error } = await supabase.from("mission_attachment_files").select("data").eq("id", file.fileId).single();
  if (error || !data) throw new Error("Pièce jointe introuvable");
  return data.data;
}
