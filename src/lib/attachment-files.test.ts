import { test } from "node:test";
import assert from "node:assert/strict";
import { loadAttachmentFiles } from "./attachment-files.server";

const fake = (rows: { id: string; data: string }[]) => ({
  from: () => ({ select: () => ({ in: async (_: string, ids: string[]) => ({ data: rows.filter((r) => ids.includes(r.id)), error: null }) }) }),
}) as never;

test("stored references are filled with their content before sending", async () => {
  const out = await loadAttachmentFiles(fake([{ id: "f1", data: "data:application/pdf;base64,AAAA" }]), [
    { name: "a.pdf", type: "application/pdf", fileId: "f1", size: 3 },
    { name: "b.pdf", type: "application/pdf", dataUrl: "data:application/pdf;base64,BBBB" },
  ]);
  assert.deepEqual(out.map((f) => f.dataUrl), ["data:application/pdf;base64,AAAA", "data:application/pdf;base64,BBBB"]);
});

test("a missing stored file blocks the send", async () => {
  await assert.rejects(loadAttachmentFiles(fake([]), [{ name: "a.pdf", type: "application/pdf", fileId: "x" }]), /introuvable/);
});
