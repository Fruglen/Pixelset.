import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { STARTER_CONTRACT_TEMPLATES, getStarterTemplate } from "@/lib/contract-templates";

const DEFAULT_BODY = `PHOTOGRAPHY SERVICES AGREEMENT

This agreement is made on {{today}} between {{business_name}} ("Photographer") and {{client_name}} ("Client").

1. SERVICES
The Photographer will provide the {{session_type}} session on {{session_date}} at {{session_location}}.

2. FEES
The total fee for the session is {{session_price}}. A retainer of {{retainer}} is due at booking and is non-refundable. The remaining balance is due on or before the session date.

3. CANCELLATION
If the Client cancels more than 14 days before the session, any payment beyond the retainer will be refunded. Rescheduling is subject to availability.

4. COPYRIGHT & USAGE
The Photographer retains copyright of all images. The Client receives a personal-use license for delivered photographs.

5. DELIVERY
Edited photographs will be delivered via an online gallery within 6 weeks of the session date.

Agreed and accepted by the parties below.`;

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = await req.json();

  // GLE-193: Seed all starter templates at once (used during signup/demo setup)
  if (body.addStarters === true) {
    const created: string[] = [];
    for (const starter of STARTER_CONTRACT_TEMPLATES) {
      const exists = await db.contractTemplate.findFirst({
        where: { userId: user.id, name: starter.name },
      });
      if (!exists) {
        const tpl = await db.contractTemplate.create({
          data: { userId: user.id, name: starter.name, body: starter.body },
        });
        created.push(tpl.id);
      }
    }
    return NextResponse.json({ created, count: created.length });
  }

  // GLE-190: Create from a starter template by id
  if (typeof body.starterId === "string") {
    const starter = getStarterTemplate(body.starterId);
    if (!starter) {
      return NextResponse.json({ error: "Unknown starter template" }, { status: 400 });
    }
    const template = await db.contractTemplate.create({
      data: { userId: user.id, name: starter.name, body: starter.body },
    });
    return NextResponse.json({ id: template.id });
  }

  // Original: create with custom name/body
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) return NextResponse.json({ error: "Name is required" }, { status: 400 });
  const template = await db.contractTemplate.create({
    data: {
      userId: user.id,
      name,
      body: typeof body.body === "string" && body.body.trim() ? body.body : DEFAULT_BODY,
    },
  });
  return NextResponse.json({ id: template.id });
}
