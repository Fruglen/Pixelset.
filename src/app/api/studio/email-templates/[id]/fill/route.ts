import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { whereLabel } from "@/lib/availability";
import { addressLine, customVariableContext, parseCustomVariables } from "@/lib/contract-vars";
import { buildEmailContext, fillTemplate } from "@/lib/email-template-fill";

// M72: a saved template with its smart fields filled for one recipient: the
// contact with that email (their next session, else their latest one), the
// studio's business details and custom variables. Body: { email?, name? }.
export async function POST(req: NextRequest, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const t = await db.studioEmailTemplate.findFirst({ where: { id: params.id, userId: user.id } });
  if (!t) return NextResponse.json({ error: "Not found" }, { status: 404 });
  const body = await req.json().catch(() => ({}));
  const email = typeof body.email === "string" ? body.email.trim().toLowerCase() : "";
  const name = typeof body.name === "string" ? body.name.trim() : "";

  const contact = email ? await db.contact.findFirst({ where: { userId: user.id, email } }) : null;
  let booking = null;
  if (contact) {
    booking =
      (await db.booking.findFirst({
        where: { userId: user.id, contactId: contact.id, startsAt: { gte: new Date() }, status: { not: "CANCELLED" } },
        include: { sessionType: true },
        orderBy: { startsAt: "asc" },
      })) ??
      (await db.booking.findFirst({
        where: { userId: user.id, contactId: contact.id, status: { not: "CANCELLED" } },
        include: { sessionType: true },
        orderBy: { startsAt: "desc" },
      }));
  }
  const profile = await db.studioProfile.findUnique({ where: { userId: user.id } });
  const ctx = buildEmailContext({
    contact: contact
      ? { name: contact.name, email: contact.email, phone: contact.phone, address: addressLine(contact.address) }
      : name || email
        ? { name, email, phone: "", address: "" }
        : null,
    booking: booking
      ? {
          title: booking.title,
          startsAt: booking.startsAt,
          location: booking.sessionType ? whereLabel(booking.sessionType, booking) : "",
          totalCents: booking.totalCents,
          retainerCents: booking.retainerCents,
        }
      : null,
    business: {
      name: user.businessName || user.name,
      photographerName: user.name,
      email: profile?.businessEmail ?? "",
      phone: profile?.businessPhone ?? "",
      address: addressLine(profile?.businessAddress),
    },
    custom: customVariableContext(parseCustomVariables(profile?.customVariablesJson)),
  });
  const filled = fillTemplate(t, ctx);
  return NextResponse.json({ ...filled, contactFound: Boolean(contact), sessionFound: Boolean(booking) });
}
