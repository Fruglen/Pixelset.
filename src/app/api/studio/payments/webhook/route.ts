// Older address of the Stripe webhook, kept so an endpoint already set up in
// Stripe keeps working. The one handler lives at /api/stripe/webhook.
export { POST } from "@/app/api/stripe/webhook/route";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
