import { test } from "node:test";
import assert from "node:assert/strict";
import { MISSION_PROP, outlookEventBody } from "./microsoft-calendar.server";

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
