import { NextRequest, NextResponse } from "next/server";
import { capturePayPalOrder } from "@/lib/processors";
import { readPayMeta } from "@/lib/pay-start";
import { settleFromMetadata } from "@/lib/stripe-events";

export const runtime = "nodejs";

// PayPal sends the client back here after they approve an invoice, booking or
// payment link payment. The details in the link are signed by Pixora, the
// money is captured server-side, and only a completed capture settles anything.
export async function GET(req: NextRequest) {
  const url = new URL(req.url);
  const origin = process.env.NEXT_PUBLIC_APP_URL || url.origin;
  const md = readPayMeta(url.searchParams.get("m") || "");
  const paypalOrder = url.searchParams.get("token") || "";
  if (!md) return NextResponse.redirect(`${origin}/`);
  const safe = (p: string) => (p && p.startsWith("/") && !p.startsWith("//") ? p : "/");
  const fail = `${origin}${safe(md.fail)}`;
  if (!paypalOrder) return NextResponse.redirect(fail);
  const cap = await capturePayPalOrder(paypalOrder);
  if ("error" in cap || cap.status !== "COMPLETED" || (cap.customId && cap.customId !== md.customId)) {
    return NextResponse.redirect(`${fail}${fail.includes("?") ? "&" : "?"}failed=1`);
  }
  await settleFromMetadata(md, cap.captureId || paypalOrder, { method: "paypal", processor: "paypal" });
  return NextResponse.redirect(`${origin}${safe(md.ok)}`);
}
