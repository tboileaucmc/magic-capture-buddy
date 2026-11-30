import { test } from "node:test";
import assert from "node:assert/strict";
import { syncOutlookFiles, validateOutlookFiles } from "./microsoft-attachments.server";
import { upsertOutlookEvent } from "./microsoft-calendar.server";

const file = { name: "ordre.pdf", type: "application/pdf", dataUrl: "data:application/pdf;base64,JVBERi0=" };
const mission = { id: "test-attachments", title: "Mission", location: "Paris", description: "Mission test", start: "2026-12-07T08:00", end: "2026-12-07T12:00", attendees: [{ email: "technicien@example.com" }], recurrence: [], meet: false, reminder15: false };
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

test("Microsoft invitation contains the PDF file before any guest is invited, with no Drive link", async () => {
  const calls: { url: string; method: string; body: Record<string, unknown> }[] = [];
  const request: typeof fetch = async (input, init) => {
    const url = String(input);
    const body = typeof init?.body === "string" ? JSON.parse(init.body) as Record<string, unknown> : {};
    calls.push({ url, method: init?.method ?? "GET", body });
    return url.includes("attachments?") ? json({ value: [] }) : json({ id: "event" });
  };
  await upsertOutlookEvent(mission, undefined, [file], {}, false, request);
  assert.deepEqual(calls.map((c) => c.method), ["POST", "GET", "POST", "PATCH"]);
  assert.deepEqual(calls[0]?.body['attendees'], []);
  assert.equal(calls[2]?.body['contentBytes'], "JVBERi0=");
  assert.equal(calls[2]?.body['name'], "ordre.pdf");
  assert.deepEqual(calls[3]?.body['attendees'], [{ type: "required", emailAddress: { address: "technicien@example.com" } }]);
  assert.equal(JSON.stringify(calls).includes("drive"), false);
});

test("a failed upload preserves the existing attachments and never sends the final invitation", async () => {
  const methods: string[] = [];
  const request: typeof fetch = async (_input, init) => {
    methods.push(init?.method ?? "GET");
    return init?.method === "POST" ? new Response("quota", { status: 403 }) : json({ value: [{ id: "old", name: "ancien.pdf", size: 2 }] });
  };
  await assert.rejects(upsertOutlookEvent(mission, "existing", [file], {}, false, request), /403/);
  assert.deepEqual(methods, ["GET", "POST"]);
});

test("unchanged attachment is retained and a removed attachment is deleted", async () => {
  const methods: string[] = [];
  const request: typeof fetch = async (input, init) => {
    methods.push(`${init?.method ?? "GET"} ${String(input).split("/").pop()}`);
    if (String(input).includes("attachments?")) return json({ value: [{ id: "same", name: "ordre.pdf", size: 5 }, { id: "removed", name: "removed.pdf", size: 4 }] });
    if (String(input).endsWith("/same")) return json({ contentBytes: "JVBERi0=", contentType: "application/pdf" });
    return new Response(null, { status: 204 });
  };
  await syncOutlookFiles("event", [file], {}, request);
  assert.deepEqual(methods, ["GET attachments?$select=id,name,size", "GET same", "DELETE removed"]);
});

test("changed file replaces its old bytes even with the same name and size", async () => {
  const methods: string[] = [];
  const request: typeof fetch = async (input, init) => {
    methods.push(init?.method ?? "GET");
    if (String(input).includes("attachments?")) return json({ value: [{ id: "old", name: "ordre.pdf", size: 5 }] });
    if (String(input).endsWith("/old") && !init?.method) return json({ contentBytes: "QUJDREU=", contentType: "application/pdf" });
    return json({ id: "new" });
  };
  await syncOutlookFiles("event", [file], {}, request);
  assert.deepEqual(methods, ["GET", "GET", "POST", "DELETE"]);
});

test("large files use sequential Microsoft upload chunks without exposing connector credentials", async () => {
  const data = new Uint8Array(7 * 1024 * 1024 + 17);
  const base64 = Buffer.from(data).toString("base64");
  const ranges: string[] = [];
  let uploaded = 0;
  const request: typeof fetch = async (input, init) => {
    if (String(input).includes("attachments?")) return json({ value: [] });
    if (String(input).endsWith("createUploadSession")) return json({ uploadUrl: "https://outlook.office.com/upload" });
    assert.equal(init?.method, "PUT");
    const headers = new Headers(init?.headers);
    assert.equal(headers.has("Authorization"), false);
    assert.equal(headers.has("X-Connection-Api-Key"), false);
    ranges.push(headers.get("Content-Range") ?? "");
    if (init?.body instanceof Uint8Array) uploaded += init.body.byteLength;
    return json({});
  };
  await syncOutlookFiles("event", [{ ...file, dataUrl: `data:application/pdf;base64,${base64}` }], { Authorization: "test", "X-Connection-Api-Key": "test" }, request);
  assert.equal(uploaded, data.byteLength);
  assert.deepEqual(ranges, [
    `bytes 0-3276799/${data.byteLength}`,
    `bytes 3276800-6553599/${data.byteLength}`,
    `bytes 6553600-${data.byteLength - 1}/${data.byteLength}`,
  ]);
});

test("35 MiB cumulative is enforced before event creation and formats remain restricted", async () => {
  assert.throws(() => validateOutlookFiles([{ ...file, type: "application/x-executable" }]), /Format non autorisé/);
  const dataUrl = `data:application/pdf;base64,${Buffer.alloc(18 * 1024 * 1024).toString("base64")}`;
  assert.doesNotThrow(() => validateOutlookFiles([{ ...file, dataUrl }]));
  assert.throws(() => validateOutlookFiles([{ ...file, dataUrl }, { ...file, name: "deux.pdf", dataUrl }]), /35 Mo cumulés/);
  let calls = 0;
  await assert.rejects(upsertOutlookEvent(mission, undefined, [{ ...file, dataUrl }, { ...file, dataUrl }], {}, false, async () => { calls += 1; return json({}); }), /35 Mo cumulés/);
  await assert.rejects(upsertOutlookEvent(mission, undefined, [{ ...file, dataUrl: "broken" }], {}, false, async () => { calls += 1; return json({}); }), /invalide/);
  assert.equal(calls, 0);
});