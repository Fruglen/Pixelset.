import { NextRequest, NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { db } from "@/lib/db";
import { applyLabUpdate } from "@/lib/lab";
import { readProdigiOrder } from "@/lib/labs/prodigi";

// Store build 2026-12-11: order progress messages from Prodigi. The address
// we give Prodigi carries ?key=<LAB_WEBHOOK_SECRET>, checked here.
export async function POST(req: NextRequest) {
  const secret = process.env.LAB_WEBHOOK_SECRET;
  if (!secret) return NextResponse.json({ error: "Lab not connected yet (LAB_WEBHOOK_SECRET is not set)" }, { status: 503 });
  const got = Buffer.from(req.nextUrl.searchParams.get("key") ?? "");
  const want = Buffer.from(secret);
  if (got.length !== want.length || !timingSafeEqual(got, want)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const data = (body.data ?? body) as Record<string, unknown>;
  const order = (data.order ?? data) as Record<string, unknown>;
  const reference = String(order.id ?? "");
  const update = readProdigiOrder(order);
  if (!reference || !update) return NextResponse.json({ ok: true, ignored: true });
  const labOrder = await db.labOrder.findFirst({ where: { provider: "prodigi", labReference: reference } });
  if (!labOrder) return NextResponse.json({ ok: true, matched: false });
  const r = await applyLabUpdate(labOrder.id, update, "LAB");
  return NextResponse.json({ ok: true, matched: true, changed: r?.changed ?? false });
}
