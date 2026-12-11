import { db } from "./db";
import { campaignAllowance } from "./plans";
import { appBaseUrl, deliveryNote, resendConnected, sendMail } from "./mailer";
import { randomBytes } from "crypto";
import { blockedEmails, markCleaned, SOURCE_LABELS } from "./subscribers";
import { getStudioProfile } from "./studio";
import { notify } from "./notify";

// Fix batch 2026-11-20: built in email campaigns (print sales, mini session
// announcements, review requests). A campaign has a subject, a body and one
// recipient source. Sending goes through the shared mailer (Resend when
// connected, honest logged-only records otherwise), writes one CampaignSend
// row per recipient, and is metered against campaignAllowance() at send time:
// a send that would go over the month's allowance is refused before any
// email leaves, with the allowance named.

export const CAMPAIGN_KINDS = [
  { id: "PRINT_SALE", label: "Print sale" },
  { id: "MINI_SESSION", label: "Mini session announcement" },
  { id: "REVIEW_REQUEST", label: "Review request" },
  { id: "MILESTONE", label: "Anniversary or milestone" },
  { id: "STUDIO_NEWS", label: "Studio news" },
  { id: "CUSTOM", label: "Custom" },
] as const;

// Gallery build 2026-12-11 (G106): an audience is one or more sources joined
// with "+", for example "COLLECTION:abc+COLLECTION:def+SUBSCRIBERS".
//   OPT_INS           everyone who ticked the marketing box in a gallery
//   SUBSCRIBERS       everyone on the marketing list (all sources)
//   SOURCE:<source>   marketing list members who joined one way (POPUP, SIGNUP_PAGE, ...)
//   CONTACTS          studio contacts
//   ALL_COLLECTIONS   people registered on any collection
//   COLLECTION:<id>   people registered on one collection
//   URL:<slug>        people registered on the gallery with that web address
export type AudienceSource = string;

const TOKEN = /^(OPT_INS|SUBSCRIBERS|CONTACTS|ALL_COLLECTIONS|COLLECTION:[\w-]+|SOURCE:[A-Z_]+|URL:[a-z0-9-]+)$/;

export function audienceTokens(a: string): string[] {
  return a.split("+").map((t) => t.trim()).filter(Boolean);
}

export function validAudience(a: unknown): a is AudienceSource {
  if (typeof a !== "string" || a.length > 4000) return false;
  const tokens = audienceTokens(a);
  return tokens.length > 0 && tokens.length <= 60 && tokens.every((t) => TOKEN.test(t));
}

/** Turn a pasted gallery link or address into its slug, for the URL source. */
export function slugFromGalleryUrl(raw: string): string {
  const v = raw.trim().toLowerCase();
  const m = v.match(/\/g\/([a-z0-9-]+)/);
  if (m) return m[1];
  return /^[a-z0-9-]+$/.test(v) ? v : "";
}

export interface Recipient {
  email: string;
  name: string;
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function dedupe(list: Recipient[]): Recipient[] {
  const seen = new Map<string, Recipient>();
  for (const r of list) {
    const email = r.email.trim().toLowerCase();
    if (!EMAIL.test(email)) continue;
    if (!seen.has(email)) seen.set(email, { email, name: r.name.trim() });
    else if (!seen.get(email)!.name && r.name.trim()) seen.get(email)!.name = r.name.trim();
  }
  return Array.from(seen.values());
}

async function resolveToken(userId: string, token: string): Promise<Recipient[]> {
  if (token === "OPT_INS") {
    return db.campaignOptIn.findMany({ where: { collection: { userId } }, select: { email: true, name: true }, orderBy: { createdAt: "asc" } });
  }
  if (token === "SUBSCRIBERS") {
    return db.subscriber.findMany({ where: { userId, status: "SUBSCRIBED" }, select: { email: true, name: true }, orderBy: { createdAt: "asc" } });
  }
  if (token.startsWith("SOURCE:")) {
    return db.subscriber.findMany({ where: { userId, status: "SUBSCRIBED", source: token.slice(7) }, select: { email: true, name: true }, orderBy: { createdAt: "asc" } });
  }
  if (token === "CONTACTS") {
    return db.contact.findMany({ where: { userId, unsubscribedAt: null }, select: { email: true, name: true }, orderBy: { createdAt: "asc" } });
  }
  if (token === "ALL_COLLECTIONS") {
    const rows = await db.emailRegistration.findMany({ where: { collection: { userId } }, select: { email: true }, orderBy: { createdAt: "asc" } });
    return rows.map((r) => ({ email: r.email, name: "" }));
  }
  const col = token.startsWith("COLLECTION:")
    ? await db.collection.findFirst({ where: { id: token.slice(11), userId }, select: { id: true } })
    : token.startsWith("URL:")
      ? await db.collection.findFirst({ where: { slug: token.slice(4), userId }, select: { id: true } })
      : null;
  if (!col) return [];
  const rows = await db.emailRegistration.findMany({ where: { collectionId: col.id }, select: { email: true }, orderBy: { createdAt: "asc" } });
  return rows.map((r) => ({ email: r.email, name: "" }));
}

/**
 * Recipients for an audience, deduplicated by address, invalid addresses
 * dropped, and anyone who unsubscribed or whose address bounced left out.
 */
export async function resolveAudience(userId: string, audience: string): Promise<Recipient[]> {
  if (!validAudience(audience)) return [];
  const all: Recipient[] = [];
  for (const t of audienceTokens(audience)) all.push(...(await resolveToken(userId, t)));
  const blocked = await blockedEmails(userId);
  return dedupe(all).filter((r) => !blocked.has(r.email));
}

async function tokenLabel(userId: string, token: string): Promise<string> {
  if (token === "OPT_INS") return "Gallery marketing opt ins";
  if (token === "SUBSCRIBERS") return "Everyone on your marketing list";
  if (token === "CONTACTS") return "Studio contacts";
  if (token === "ALL_COLLECTIONS") return "Registrations on all collections";
  if (token.startsWith("SOURCE:")) return `Marketing list: ${SOURCE_LABELS[token.slice(7)] ?? token.slice(7)}`;
  if (token.startsWith("URL:")) return `Registrations on the gallery /g/${token.slice(4)}`;
  const c = await db.collection.findFirst({ where: { id: token.slice(11), userId }, select: { name: true } });
  return c ? `Registrations on ${c.name}` : "Registrations on a deleted collection";
}

export async function audienceLabel(userId: string, audience: string): Promise<string> {
  if (!validAudience(audience)) return "Unknown audience";
  const labels = [];
  for (const t of audienceTokens(audience)) labels.push(await tokenLabel(userId, t));
  return labels.join(" + ");
}

/** Personalise a body or subject: {name} becomes the first name, or "there" when unknown. */
export function personalise(text: string, r: Recipient, business: string): string {
  const first = r.name.split(/\s+/)[0] || "there";
  return text.replace(/\{name\}/g, first).replace(/\{business\}/g, business);
}

const esc = (t: string) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
const httpUrl = (u: string) => (/^https?:\/\/[^\s"<>]+$/i.test(u.trim()) ? u.trim() : "");

export interface CampaignLook {
  subject: string;
  body: string;
  coverImageUrl: string;
  buttonLabel: string;
  buttonUrl: string;
}

/** The email as HTML: cover image, message, button, then who sent it, their address and the unsubscribe link. */
export function campaignHtml(c: CampaignLook, opts: { business: string; address: string; unsubscribeUrl: string; pixelUrl?: string }): string {
  const cover = c.coverImageUrl ? httpUrl(c.coverImageUrl.startsWith("/") ? `${appBaseUrl()}${c.coverImageUrl}` : c.coverImageUrl) : "";
  const button = httpUrl(c.buttonUrl);
  const paras = esc(c.body)
    .split(/\n\n+/)
    .map((p) => `<p style="margin:0 0 16px;">${p.replace(/\n/g, "<br/>")}</p>`)
    .join("");
  return `<div style="font-family:'Inter Tight','Helvetica Neue',Helvetica,Arial,sans-serif;color:#111111;line-height:1.6;max-width:560px;margin:0 auto;padding:24px;">${
    cover ? `<img src="${esc(cover)}" alt="" style="display:block;width:100%;height:auto;border-radius:2px;margin:0 0 20px;"/>` : ""
  }${paras}${
    button && c.buttonLabel.trim()
      ? `<p style="margin:24px 0;"><a href="${esc(button)}" style="display:inline-block;background:#111111;color:#ffffff;text-decoration:none;padding:12px 22px;border-radius:2px;font-weight:700;font-size:14px;">${esc(c.buttonLabel.trim())}</a></p>`
      : ""
  }<hr style="border:none;border-top:1px solid #e2e2e2;margin:28px 0 14px;"/><p style="font-family:Arial,sans-serif;font-size:12px;color:#555555;margin:0;">Sent by ${esc(opts.business)}${
    opts.address ? `, ${esc(opts.address).replace(/\n/g, ", ")}` : ""
  }.<br/><a href="${esc(opts.unsubscribeUrl)}" style="color:#555555;">Unsubscribe</a></p>${
    opts.pixelUrl ? `<img src="${esc(opts.pixelUrl)}" width="1" height="1" alt="" style="display:none;"/>` : ""
  }</div>`;
}

export function campaignText(c: CampaignLook, opts: { business: string; address: string; unsubscribeUrl: string }): string {
  const button = httpUrl(c.buttonUrl);
  return `${c.body}${button && c.buttonLabel.trim() ? `\n\n${c.buttonLabel.trim()}: ${button}` : ""}\n\nSent by ${opts.business}${opts.address ? `, ${opts.address.replace(/\n/g, ", ")}` : ""}. Unsubscribe: ${opts.unsubscribeUrl}`;
}

async function senderDetails(userId: string) {
  const [owner, profile] = await Promise.all([
    db.user.findUnique({ where: { id: userId }, select: { businessName: true, name: true, email: true } }),
    getStudioProfile(userId),
  ]);
  return { business: owner?.businessName || owner?.name || "your photographer", address: (profile.businessAddress || "").trim(), ownerEmail: owner?.email || "" };
}

export const ADDRESS_REQUIRED = "Add your business address before sending. Marketing email must show who sent it and a postal address. Open Marketing, Settings.";

/** G105: send one copy to the photographer (or another address) to check how it looks. Not counted, not logged as a send. */
export async function sendTestCampaign(userId: string, campaignId: string, to?: string): Promise<{ ok: boolean; status: number; error?: string; to?: string; delivered?: boolean }> {
  const campaign = await db.campaign.findFirst({ where: { id: campaignId, userId } });
  if (!campaign) return { ok: false, status: 404, error: "Campaign not found" };
  if (!campaign.subject.trim() || !campaign.body.trim()) return { ok: false, status: 400, error: "Add a subject and a message first" };
  const s = await senderDetails(userId);
  const target = (to || s.ownerEmail).trim().toLowerCase();
  if (!EMAIL.test(target)) return { ok: false, status: 400, error: "Enter a valid email address for the test" };
  const r = { email: target, name: "" };
  const look = { ...campaign, subject: personalise(campaign.subject, r, s.business), body: personalise(campaign.body, r, s.business) };
  const opts = { business: s.business, address: s.address || "(your business address goes here)", unsubscribeUrl: `${appBaseUrl()}/unsubscribe` };
  const result = await sendMail({ userId, to: target, subject: `[Test] ${look.subject}`, text: campaignText(look, opts), html: campaignHtml(look, opts) });
  if (result.error) return { ok: false, status: 502, error: `The test could not be sent: ${result.error}` };
  return { ok: true, status: 200, to: target, delivered: result.sent };
}

export type SendOutcome =
  | { ok: true; total: number; delivered: number; logged: number; failed: number; mode: "resend" | "logged" }
  | { ok: false; status: number; error: string; allowance?: { limit: number; used: number; remaining: number } };

export async function sendCampaign(userId: string, campaignId: string, opts: { scheduled?: boolean } = {}): Promise<SendOutcome> {
  const campaign = await db.campaign.findFirst({ where: { id: campaignId, userId } });
  if (!campaign) return { ok: false, status: 404, error: "Campaign not found" };
  if (campaign.status === "SENT") return { ok: false, status: 409, error: "This campaign was already sent. Duplicate it to send again." };
  // GLE-225: a scheduled campaign is never sent by the immediate-send path
  // before its time.
  if (campaign.scheduledFor && campaign.scheduledFor.getTime() > Date.now()) {
    return { ok: false, status: 409, error: `This campaign is scheduled for ${campaign.scheduledFor.toLocaleString("en-US")} and has not been sent. Clear the schedule to send it now.` };
  }
  if (!campaign.subject.trim() || !campaign.body.trim()) return { ok: false, status: 400, error: "Add a subject and a message before sending" };
  // G109: no campaign leaves without a postal address in the footer.
  const sender = await senderDetails(userId);
  if (!sender.address) return { ok: false, status: 400, error: ADDRESS_REQUIRED };
  const recipients = await resolveAudience(userId, campaign.audience);
  if (recipients.length === 0) return { ok: false, status: 400, error: "That recipient source has no valid email addresses yet" };

  // Metering happens here, at send time, against the live allowance.
  const allowance = await campaignAllowance(userId);
  if (recipients.length > allowance.remaining) {
    return {
      ok: false,
      status: 402,
      error:
        allowance.remaining === 0
          ? `You have reached this month's limit of ${allowance.limit.toLocaleString("en-US")} campaign emails. Nothing was sent. The count starts again on the 1st, or you can add 5,000 more sends a month in Settings > Plan.`
          : `This campaign would go to ${recipients.length.toLocaleString("en-US")} people, but you have ${allowance.remaining.toLocaleString("en-US")} of your ${allowance.limit.toLocaleString("en-US")} campaign emails left this month (${allowance.used.toLocaleString("en-US")} used). Nothing was sent. Send to fewer people, wait for the 1st, or add 5,000 more sends a month in Settings > Plan.`,
      allowance: { limit: allowance.limit, used: allowance.used, remaining: allowance.remaining },
    };
  }

  // Claim the campaign first so a scheduler run and a button press cannot both send it.
  const claim = await db.campaign.updateMany({ where: { id: campaign.id, status: { not: "SENT" } }, data: { status: "SENT", sentAt: new Date(), scheduledFor: null } });
  if (claim.count === 0) return { ok: false, status: 409, error: "This campaign was already sent." };

  const business = sender.business;
  let delivered = 0;
  let logged = 0;
  let failed = 0;
  for (const r of recipients) {
    const token = randomBytes(18).toString("base64url");
    const look = { ...campaign, subject: personalise(campaign.subject, r, business), body: personalise(campaign.body, r, business) };
    const o = { business, address: sender.address, unsubscribeUrl: `${appBaseUrl()}/unsubscribe?t=${token}`, pixelUrl: `${appBaseUrl()}/api/campaigns/open/${token}` };
    const result = await sendMail({ userId, to: r.email, subject: look.subject, text: campaignText(look, o), html: campaignHtml(look, o) });
    const status = result.sent ? "DELIVERED" : result.error ? "FAILED" : "LOGGED";
    if (status === "DELIVERED") delivered++;
    else if (status === "LOGGED") logged++;
    else failed++;
    // An address the mail service rejects outright is taken off the list ("cleaned").
    if (result.error && /invalid|not exist|bounce|rejected|suppress/i.test(result.error)) await markCleaned(userId, r.email).catch(() => undefined);
    await db.campaignSend.create({ data: { campaignId: campaign.id, email: r.email, status, detail: deliveryNote(result), token } });
  }
  void opts;
  return { ok: true, total: recipients.length, delivered, logged, failed, mode: resendConnected() ? "resend" : "logged" };
}

/** G107: send every scheduled campaign whose time has come. Called by the scheduler and when the dashboard opens. */
export async function sendDueCampaigns(userId?: string): Promise<{ id: string; name: string; ok: boolean; note: string }[]> {
  const due = await db.campaign.findMany({
    where: { status: "SCHEDULED", scheduledFor: { lte: new Date() }, ...(userId ? { userId } : {}) },
    select: { id: true, userId: true, name: true },
    take: 50,
  });
  const out = [];
  for (const c of due) {
    const r = await sendCampaign(c.userId, c.id, { scheduled: true });
    if (r.ok) {
      await notify(c.userId, "SYSTEM", `Scheduled campaign “${c.name}” was sent`, `${r.total} recipient${r.total === 1 ? "" : "s"}.`, "/collections/marketing");
      out.push({ id: c.id, name: c.name, ok: true, note: `${r.total} recipients` });
    } else {
      // Park it as a draft with the reason, so it does not retry forever.
      await db.campaign.updateMany({ where: { id: c.id, status: "SCHEDULED" }, data: { status: "DRAFT", scheduledFor: null } });
      await notify(c.userId, "SYSTEM", `Scheduled campaign “${c.name}” was not sent`, r.error, "/collections/marketing");
      out.push({ id: c.id, name: c.name, ok: false, note: r.error });
    }
  }
  return out;
}

/** G108: sent, opened, failed and unsubscribed counts with the open rate. */
export function campaignStats(sends: { status: string; openedAt: Date | string | null; unsubscribedAt: Date | string | null }[]) {
  const sent = sends.filter((s) => s.status !== "FAILED").length;
  const opened = sends.filter((s) => s.openedAt).length;
  const rejected = sends.filter((s) => s.status === "FAILED").length;
  const unsubscribed = sends.filter((s) => s.unsubscribedAt).length;
  return { sent, opened, rejected, unsubscribed, openRate: sent > 0 ? Math.round((opened / sent) * 1000) / 10 : 0 };
}
