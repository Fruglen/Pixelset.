import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { permissionError } from "@/lib/team";
import { cancelAtCostOrder, quoteAtCost, startAtCostOrder, type AtCostLine } from "@/lib/store-at-cost";

// Store build (S25): order prints for the studio at the lab's price.
// POST { collectionId, lines, confirm? }: a quote, or with confirm the saved
// order and the card page address. DELETE ?order= cancels one left unpaid.
function readLines(raw: unknown): AtCostLine[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter((x): x is Record<string, unknown> => !!x && typeof x === "object")
    .map((x) => ({ productId: String(x.productId ?? ""), variantId: String(x.variantId ?? ""), photoId: String(x.photoId ?? ""), qty: Number(x.qty) || 1 }));
}

export async function POST(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const denied = await permissionError("manage_store");
  if (denied) return NextResponse.json({ error: denied }, { status: 403 });
  const body = await req.json().catch(() => ({}));
  const collectionId = typeof body.collectionId === "string" ? body.collectionId : "";
  const lines = readLines(body.lines);
  if (!body.confirm) {
    const quote = await quoteAtCost(user.id, collectionId, lines);
    return "error" in quote ? NextResponse.json({ error: quote.error }, { status: 400 }) : NextResponse.json(quote);
  }
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  const out = await startAtCostOrder(user.id, collectionId, lines, origin);
  if ("error" in out) return NextResponse.json({ error: out.error }, { status: out.status });
  return NextResponse.json(out);
}

export async function DELETE(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const ok = await cancelAtCostOrder(user.id, req.nextUrl.searchParams.get("order") ?? "");
  return NextResponse.json({ ok });
}
