import { test } from "node:test";
import assert from "node:assert/strict";
import { buildIcs, isOfferOpen, newFeedToken, parsePreferred, validBlock } from "../src/lib/studio-scheduling";

test("calendar feed: valid ICS with escaping, folding and cancelled events", () => {
  const ics = buildIcs("Studio; sessions", [
    {
      uid: "b1",
      title: "Family session, Emma",
      startsAt: new Date("2027-01-05T15:00:00Z"),
      endsAt: new Date("2027-01-05T16:00:00Z"),
      location: "Main St, Dallas",
      description: "Line one\nLine two " + "x".repeat(120),
    },
    { uid: "b2", title: "Moved", startsAt: new Date("2027-01-06T15:00:00Z"), endsAt: new Date("2027-01-06T16:00:00Z"), status: "CANCELLED" },
  ]);
  assert.match(ics, /^BEGIN:VCALENDAR\r\n/);
  assert.match(ics, /END:VCALENDAR\r\n?$/);
  assert.match(ics, /X-WR-CALNAME:Studio\\; sessions/);
  assert.match(ics, /SUMMARY:Family session\\, Emma/);
  assert.match(ics, /DTSTART:20270105T150000Z/);
  assert.match(ics, /Line one\\nLine two/);
  assert.match(ics, /STATUS:CANCELLED/);
  for (const line of ics.split("\r\n")) assert.ok(Buffer.byteLength(line) <= 75, `line too long: ${line}`);
  assert.equal((ics.match(/BEGIN:VEVENT/g) ?? []).length, 2);
});

test("calendar feed tokens are long and unguessable", () => {
  const a = newFeedToken();
  const b = newFeedToken();
  assert.ok(a.length >= 20);
  assert.notEqual(a, b);
  assert.match(a, /^[A-Za-z0-9_-]+$/);
});

test("days off: start and end checked, at most a year", () => {
  assert.ok("error" in validBlock("nope", "2027-01-01T00:00:00Z"));
  assert.ok("error" in validBlock("2027-01-02T00:00:00Z", "2027-01-01T00:00:00Z"));
  assert.ok("error" in validBlock("2027-01-01T00:00:00Z", "2028-06-01T00:00:00Z"));
  const ok = validBlock("2027-01-01T00:00:00Z", "2027-01-03T00:00:00Z");
  assert.ok(!("error" in ok));
});

test("time requests: up to three future times, bad input dropped", () => {
  const future = new Date(Date.now() + 5 * 86_400_000).toISOString().slice(0, 10);
  const got = parsePreferred([
    { date: future, time: "10:00" },
    { date: "2001-01-01", time: "10:00" },
    { date: future, time: "25:00" },
    { date: future, time: "11:30" },
    { date: future, time: "12:00" },
    { date: future, time: "13:00" },
    "junk",
  ]);
  assert.deepEqual(got.map((p) => p.time), ["10:00", "11:30", "12:00"]);
  assert.deepEqual(parsePreferred("not a list"), []);
});

test("waitlist offers: open only while waiting and before expiry", () => {
  const now = Date.now();
  assert.equal(isOfferOpen({ status: "WAITLIST", offerExpiresAt: new Date(now + 60_000) }, now), true);
  assert.equal(isOfferOpen({ status: "WAITLIST", offerExpiresAt: new Date(now - 60_000) }, now), false);
  assert.equal(isOfferOpen({ status: "WAITLIST", offerExpiresAt: null }, now), false);
  assert.equal(isOfferOpen({ status: "CONFIRMED", offerExpiresAt: new Date(now + 60_000) }, now), false);
});
