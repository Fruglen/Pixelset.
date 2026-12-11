import { NextRequest, NextResponse } from "next/server";
import { db } from "@/lib/db";
import { convertQuoteToInvoice, fmtMoney, logStudioMessage, calcTotals, selectedQuoteItems, validateQuoteSelection } from "@/lib/studio";
import { notify } from "@/lib/notify";
import { applyQuantities, parseQuoteItemsWithQty, validateQuoteQuantities } from "@/lib/quote-qty";

// Public quote response: accept (converts to a draft invoice) or decline.
export async function POST(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const quote = await db.quote.findUnique({
    where: { token: params.token },
    include: { contact: true },
  });
  if (!quote) return NextResponse.json({ error: "Quote not found" }, { status: 404 });
  if (quote.status === "DRAFT") {
    return NextResponse.json({ error: "This quote isn't open for review yet." }, { status: 400 });
  }
  if (quote.status === "CANCELLED") {
    return NextResponse.json({ error: "This quote was cancelled and can no longer be accepted.", status: "CANCELLED" }, { status: 409 });
  }
  if (quote.status !== "SENT") {
    return NextResponse.json({ ok: true, status: quote.status });
  }
  if (quote.validUntil && quote.validUntil.getTime() < Date.now()) {
    return NextResponse.json({ error: "This quote has expired, ask for a fresh one." }, { status: 400 });
  }

  const body = await req.json();
  const action = body.action === "decline" ? "decline" : body.action === "accept" ? "accept" : "";
  if (!action) return NextResponse.json({ error: "Invalid action" }, { status: 400 });

  if (action === "accept") {
    // Phase 5B: the client's package and option selection is validated and stored.
    const items = parseQuoteItemsWithQty(quote.items);
    const checked = validateQuoteSelection(items, body.selection ?? items.map((_, i) => i).filter((i) => items[i].kind === "fixed"));
    if ("error" in checked) return NextResponse.json({ error: checked.error }, { status: 400 });
    // M50: the client's quantities are validated against each item's min / max and saved.
    const qty = validateQuoteQuantities(items, body.quantities);
    if (!qty.ok) return NextResponse.json({ error: qty.error }, { status: 400 });
    const selection = JSON.stringify(checked.selection);
    const quantities = JSON.stringify(qty.quantities);
    const finalItems = applyQuantities(items, qty.quantities);
    const total = calcTotals(selectedQuoteItems(finalItems, checked.selection), quote.taxRate, quote.discountType, quote.discountValue).total;
    await db.quote.update({
      where: { id: quote.id },
      data: { status: "ACCEPTED", acceptedAt: new Date(), selection, quantities },
    });
    // The invoice gets the chosen quantities (items JSON with the quantities applied).
    const invoice = await convertQuoteToInvoice({ ...quote, selection, items: JSON.stringify(finalItems) });
    await notify(quote.userId, "QUOTE_ACCEPTED", `${quote.contact?.name ?? "A client"} accepted ${quote.number}`, `${fmtMoney(total)}, draft ${invoice.number} created`, `/studio/invoices/${invoice.id}`);
    await logStudioMessage(quote.userId, {
      kind: "QUOTE",
      name: quote.contact?.name ?? "",
      email: quote.contact?.email ?? "",
      subject: `Quote ${quote.number} accepted`,
      body: `${quote.contact?.name ?? "The client"} accepted quote ${quote.number}. Selected: ${selectedQuoteItems(finalItems, checked.selection).map((i) => (i.qty !== 1 ? `${i.qty} × ${i.description}` : i.description)).join(", ")} (${fmtMoney(total)}). A draft invoice (${invoice.number}) was created from it.`,
    });
    return NextResponse.json({ ok: true, status: "ACCEPTED" });
  }

  await db.quote.update({
    where: { id: quote.id },
    data: { status: "DECLINED", declinedAt: new Date() },
  });
  await logStudioMessage(quote.userId, {
    kind: "QUOTE",
    name: quote.contact?.name ?? "",
    email: quote.contact?.email ?? "",
    subject: `Quote ${quote.number} declined`,
    body: `${quote.contact?.name ?? "The client"} declined quote ${quote.number}.`,
  });
  return NextResponse.json({ ok: true, status: "DECLINED" });
}
