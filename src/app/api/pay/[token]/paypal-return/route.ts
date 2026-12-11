import { NextRequest, NextResponse } from "next/server";

// Older PayPal return address. PayPal payments now come back through
// /api/pay-return/paypal, which carries signed details. Nothing is settled
// here, so a link typed by hand can never mark an invoice paid.
export async function GET(req: NextRequest, props: { params: Promise<{ token: string }> }) {
  const params = await props.params;
  const origin = process.env.NEXT_PUBLIC_APP_URL || new URL(req.url).origin;
  return NextResponse.redirect(`${origin}/pay/${params.token}`);
}
