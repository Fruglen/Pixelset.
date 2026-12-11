import { NextRequest, NextResponse } from "next/server";
import { applyLabUpdate, labOrderForWhcc } from "@/lib/lab";
import { readWhccEvent, verifyWhccSignature } from "@/lib/labs/whcc";

// Store build 2026-12-11: order progress messages from WHCC (accepted,
// rejected, shipped, cancelled). Every message must carry a valid
// WHCC-Signature made with WHCC_WEBHOOK_SECRET; without the secret the
// endpoint is off and says so.
export async function POST(req: NextRequest) {
  const secret = process.env.WHCC_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Lab not connected yet (WHCC_WEBHOOK_SECRET is not set)" }, { status: 503 });
  const raw = await req.text();
  if (!verifyWhccSignature(req.headers.get("whcc-signature") ?? "", raw, secret)) return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  let body: Record<string, unknown> = {};
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad body" }, { status: 400 });
  }
  const event = readWhccEvent(body);
  // Answer 200 for message types we do not use, so WHCC does not keep retrying them.
  if (!event) return NextResponse.json({ ok: true, ignored: true });
  const labOrder = await labOrderForWhcc(event.confirmationId);
  if (!labOrder) return NextResponse.json({ ok: true, matched: false });
  const r = await applyLabUpdate(labOrder.id, event, "LAB");
  return NextResponse.json({ ok: true, matched: true, changed: r?.changed ?? false });
}
