// M72: fill a saved email template's smart fields for one contact (server side).
import { fmtMoney, renderSmartFields, type SmartFieldContext } from "./studio";
import { formatDate } from "./utils";
import { unresolvedTokens } from "./email-templates";

export interface FillSources {
  contact?: { name: string; email: string; phone: string; address: string } | null;
  booking?: {
    title: string;
    startsAt: Date;
    location?: string;
    totalCents: number;
    retainerCents: number;
  } | null;
  business: { name: string; photographerName: string; email: string; phone: string; address: string };
  custom?: Record<string, string>;
  now?: Date;
}

export function sessionLabel(d: Date): string {
  return `${formatDate(d)} at ${d.toLocaleTimeString("en-US", { hour: "numeric", minute: "2-digit" })}`;
}

/** The smart field values for an email to this contact (their next session, else their latest). */
export function buildEmailContext(src: FillSources): SmartFieldContext {
  const c = src.contact;
  const b = src.booking;
  const firstName = c?.name ? c.name.trim().split(/\s+/)[0] : "";
  return {
    client_name: c?.name ?? "",
    client_first_name: firstName,
    client_email: c?.email ?? "",
    client_phone: c?.phone ?? "",
    client_address: c?.address ?? "",
    session_type: b?.title ?? "",
    session_date: b ? sessionLabel(b.startsAt) : "",
    session_location: b?.location ?? "",
    session_price: b ? fmtMoney(b.totalCents) : "",
    retainer: b && b.retainerCents ? fmtMoney(b.retainerCents) : "",
    business_name: src.business.name,
    business_email: src.business.email,
    business_phone: src.business.phone,
    business_address: src.business.address,
    photographer_name: src.business.photographerName,
    today: formatDate(src.now ?? new Date()),
    ...(src.custom ?? {}),
  };
}

/** Fill subject and body; returns the tokens nothing was known for, so the photographer can fill them in. */
export function fillTemplate(t: { subject: string; body: string }, ctx: SmartFieldContext): { subject: string; body: string; missing: string[] } {
  const subject = renderSmartFields(t.subject, ctx);
  const body = renderSmartFields(t.body, ctx);
  return { subject, body, missing: unresolvedTokens(`${subject}\n${body}`) };
}
