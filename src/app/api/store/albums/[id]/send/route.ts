import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { albumOrderSheet } from "@/lib/album-sheet";
import { sendMail, deliveryNote } from "@/lib/mailer";

// S15: email an approved album's order sheet to the studio's lab (the lab
// email in Store settings). The design is then marked as sent to the lab.
export async function POST(_req: Request, props: { params: Promise<{ id: string }> }) {
  const params = await props.params;
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Not signed in" }, { status: 401 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const design = await db.albumDesign.findFirst({ where: { id: params.id, userId: user.id } });
  if (!design) return NextResponse.json({ error: "Not found" }, { status: 404 });
  if (design.status !== "APPROVED" && design.status !== "SENT_TO_LAB") {
    return NextResponse.json({ error: "Approve the design first, then send it to the lab." }, { status: 400 });
  }
  const store = await db.storeProfile.findUnique({ where: { userId: user.id }, select: { labEmail: true } });
  const to = (store?.labEmail || "").trim();
  if (!/.+@.+\..+/.test(to)) {
    return NextResponse.json({ error: "Add your lab's email address in Store settings, or download the order sheet and send it yourself." }, { status: 400 });
  }
  const studio = user.businessName || user.name || "the studio";
  const mail = await sendMail({ userId: user.id, to, subject: `Album order: ${design.title || "album"}, ${studio}`, text: albumOrderSheet(design, studio) });
  if (!mail.sent) {
    return NextResponse.json({ error: `The order sheet could not be emailed (${deliveryNote(mail)}). Download it and send it yourself, or connect email sending.` }, { status: 400 });
  }
  await db.albumDesign.update({ where: { id: design.id }, data: { status: "SENT_TO_LAB" } });
  return NextResponse.json({ ok: true, detail: `Order sheet emailed to ${to}.` });
}
