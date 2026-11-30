import { test } from "node:test";
import assert from "node:assert/strict";
import { MISSION_PROP, outlookEventBody, pickOutlookKey } from "./microsoft-calendar.server";

const m = { id: "a1", title: "T", location: "L", description: "D", start: "2026-12-07T09:00", end: "2026-12-07T10:00", attendees: [{ email: "x@y.fr", displayName: "X" }], recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"], meet: false, reminder15: false };

test("a weekly mission becomes a tagged Outlook series", () => {
  const b = outlookEventBody(m, [], true);
  assert.deepEqual(b.recurrence?.pattern.daysOfWeek, ["monday"]);
  assert.deepEqual(b.singleValueExtendedProperties, [{ id: MISSION_PROP, value: "a1" }]);
});

test("editing one occurrence never rewrites series identity", () => {
  const b = outlookEventBody(m, [], false);
  assert.equal(b.recurrence, undefined);
  assert.equal(b.singleValueExtendedProperties, undefined);
});

const headers = (key: string) => ({ "X-Connection-Api-Key": key });
const json = (owner: string) => new Response(JSON.stringify({ owner: { address: owner } }), { status: 200 });

test("only the mailbox matching the sender is ever used", async () => {
  const asked: string[] = [];
  const owners: Record<string, string> = { k1: "Charles-Antoine MAILLARD <camaillard@cinemeccanica.fr>", k2: "noreply@cinemeccanica.fr" };
  const request = (async (_url: unknown, init?: { headers?: Record<string, string> }) => {
    const key = init?.headers?.["X-Connection-Api-Key"] || "";
    asked.push(key);
    return json(owners[key] || "");
  }) as unknown as typeof fetch;

  assert.equal(await pickOutlookKey(["k1", "k2"], "noreply@cinemeccanica.fr", headers, request), "k2");
  assert.equal(await pickOutlookKey(["k1", "k2"], "noreply@cinemeccanica.fr", headers, request), "k2");
  assert.deepEqual(asked, ["k1", "k2"], "the wrong mailbox is never asked twice");
});

test("no matching mailbox keeps Microsoft sending off", async () => {
  const request = (async () => json("someone@else.fr")) as unknown as typeof fetch;
  assert.equal(await pickOutlookKey(["a"], "noreply@cinemeccanica.fr", headers, request), undefined);
});

test("an unreachable mailbox is asked again later", async () => {
  let calls = 0;
  const request = (async () => {
    calls += 1;
    return calls === 1 ? new Response("boom", { status: 500 }) : json("noreply@cinemeccanica.fr");
  }) as unknown as typeof fetch;

  assert.equal(await pickOutlookKey(["t1"], "noreply@cinemeccanica.fr", headers, request), undefined);
  assert.equal(await pickOutlookKey(["t1"], "noreply@cinemeccanica.fr", headers, request), "t1");
});
