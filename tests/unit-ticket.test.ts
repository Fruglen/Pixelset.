import { test } from "node:test";
import assert from "node:assert/strict";
process.env.SESSION_SECRET ||= "unit-ticket-secret-123456";
import { issueDownloadTicket, readDownloadTicket, DOWNLOAD_TICKET_TTL_SECONDS } from "../src/lib/gallery-auth";

const access = { pw: true, email: "a@b.co", name: "A", sets: ["s1"], lists: ["l1"], verified: "v", group: "g1" };

test("a ticket carries the gallery access for its own gallery", () => {
  const { ticket, expiresAt } = issueDownloadTicket("col1", access);
  const got = readDownloadTicket("col1", ticket);
  assert.ok(got);
  assert.equal(got!.pw, true);
  assert.equal(got!.email, "a@b.co");
  assert.deepEqual(got!.sets, ["s1"]);
  assert.equal(got!.group, "g1");
  assert.ok(Date.parse(expiresAt) > Date.now());
});

test("a ticket is refused for another gallery", () => {
  const { ticket } = issueDownloadTicket("col1", access);
  assert.equal(readDownloadTicket("col2", ticket), null);
});

test("an expired ticket is refused", () => {
  const now = Date.now();
  const { ticket } = issueDownloadTicket("col1", access, now);
  assert.ok(readDownloadTicket("col1", ticket, now + (DOWNLOAD_TICKET_TTL_SECONDS - 1) * 1000));
  assert.equal(readDownloadTicket("col1", ticket, now + (DOWNLOAD_TICKET_TTL_SECONDS + 1) * 1000), null);
});

test("an altered ticket is refused", () => {
  const { ticket } = issueDownloadTicket("col1", { ...access, pw: false });
  const [payload, sig] = ticket.split(".");
  const data = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
  data.a.pw = true;
  const forged = Buffer.from(JSON.stringify(data)).toString("base64url") + "." + sig;
  assert.equal(readDownloadTicket("col1", forged), null);
  assert.equal(readDownloadTicket("col1", "junk"), null);
  assert.equal(readDownloadTicket("col1", ""), null);
});
