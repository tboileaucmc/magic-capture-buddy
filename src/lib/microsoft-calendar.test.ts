import { expect, test } from "bun:test";
import { MISSION_PROP, outlookEventBody } from "./microsoft-calendar.server";

const m = { id: "a1", title: "T", location: "L", description: "D", start: "2026-12-07T09:00", end: "2026-12-07T10:00", attendees: [{ email: "x@y.fr", displayName: "X" }], recurrence: ["RRULE:FREQ=WEEKLY;BYDAY=MO"], meet: false, reminder15: false };

test("a weekly mission becomes a tagged Outlook series", () => {
  const b = outlookEventBody(m, [], true) as Record<string, any>;
  expect(b["recurrence"].pattern.daysOfWeek).toEqual(["monday"]);
  expect(b["singleValueExtendedProperties"]).toEqual([{ id: MISSION_PROP, value: "a1" }]);
});

test("editing one occurrence never rewrites series identity", () => {
  const b = outlookEventBody(m, [], false) as Record<string, unknown>;
  expect(b["recurrence"]).toBeUndefined();
  expect(b["singleValueExtendedProperties"]).toBeUndefined();
});
