import { NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { mailDeliveryConfigured, sendMail } from "@/lib/mailer";

// Phase 5A, "Send test email" button in Settings. Sends to the account email
// and reports success or the provider error verbatim.
export async function POST() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("settings");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  if (!(await mailDeliveryConfigured(user.id))) {
    return NextResponse.json(
      { error: "Email sending is not configured on this server, so a test email cannot be delivered." },
      { status: 400 }
    );
  }
  const result = await sendMail({
    userId: user.id,
    to: user.email,
    subject: "Pixora test email",
    text: `Hi ${user.name},

This is a test email from your Pixora account. Email sending through Resend is working.

If you received this, gallery invites, booking confirmations, invoices, and all other app emails will be delivered for real.`,
  });
  if (!result.sent) {
    return NextResponse.json({ error: result.error || "The provider did not accept the message" }, { status: 502 });
  }
  return NextResponse.json({ ok: true, to: user.email, resendId: result.id ?? null });
}
