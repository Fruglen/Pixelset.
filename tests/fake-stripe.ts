// A small local stand-in for the Stripe HTTP API (and PayPal's order API),
// used by tests/e2e-pay.test.ts. It keeps everything in memory, never talks to
// the internet, and sends signed webhook events to the app the way Stripe does.
//
// Run by itself for manual checks:
//   FAKE_WEBHOOK_URL=http://127.0.0.1:3101/api/stripe/webhook FAKE_WEBHOOK_SECRET=whsec_test \
//     node --import tsx tests/fake-stripe.ts 4242
// then open the checkout "url" the app returns, or POST /__test/pay/<session id>.
import http from "node:http";
import { createHmac, randomBytes } from "node:crypto";

type Obj = Record<string, any>;

const rid = (p: string) => `${p}_${randomBytes(9).toString("hex")}`;

/** Parse Stripe form encoding (a[b][0]=c) into nested objects. */
export function parseForm(body: string): Obj {
  const out: Obj = {};
  new URLSearchParams(body).forEach((v, k) => {
    const path = k.replace(/\]/g, "").split("[");
    let cur: any = out;
    path.forEach((key: string, i: number) => {
      if (i === path.length - 1) cur[key] = v;
      else {
        if (cur[key] === undefined) cur[key] = {};
        cur = cur[key];
      }
    });
  });
  return out;
}
const list = (v: any): any[] => (v === undefined ? [] : Array.isArray(v) ? v : Object.keys(v).sort((a, b) => Number(a) - Number(b)).map((k) => v[k]));

export interface FakeStripe {
  port: number;
  base: string;
  calls: { method: string; path: string; params: Obj; account: string }[];
  sessions: Map<string, Obj>;
  subscriptions: Map<string, Obj>;
  refunds: Obj[];
  payouts: Obj[];
  events: Obj[];
  /** The client "pays" a Checkout session: Stripe marks it paid and sends its webhooks. */
  pay(sessionId: string): Promise<Obj>;
  failPayment(sessionId: string): Promise<void>;
  dispute(paymentIntent: string, amount: number): Promise<void>;
  renew(subscriptionId: string, ok?: boolean): Promise<void>;
  endSubscription(subscriptionId: string): Promise<void>;
  /** Send any event (signed) to the app; returns the HTTP status and JSON. */
  send(type: string, object: Obj, opts?: { id?: string; secret?: string; account?: string }): Promise<{ status: number; json: Obj }>;
  close(): Promise<void>;
}

export async function startFakeStripe(opts: { port?: number; webhookUrl?: string; webhookSecret?: string } = {}): Promise<FakeStripe> {
  const sessions = new Map<string, Obj>();
  const intents = new Map<string, Obj>();
  const products = new Map<string, Obj>();
  const prices = new Map<string, Obj>();
  const subscriptions = new Map<string, Obj>();
  const paypalOrders = new Map<string, Obj>();
  const refunds: Obj[] = [];
  const payouts: Obj[] = [];
  const events: Obj[] = [];
  const calls: FakeStripe["calls"] = [];
  const webhookUrl = opts.webhookUrl || process.env.FAKE_WEBHOOK_URL || "";
  const webhookSecret = opts.webhookSecret || process.env.FAKE_WEBHOOK_SECRET || "whsec_test";
  let base = "";

  async function send(type: string, object: Obj, o: { id?: string; secret?: string; account?: string } = {}) {
    const event: Obj = { id: o.id || rid("evt"), object: "event", type, created: Math.floor(Date.now() / 1000), livemode: false, data: { object } };
    if (o.account) event.account = o.account;
    events.push(event);
    if (!webhookUrl) return { status: 0, json: {} };
    const payload = JSON.stringify(event);
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac("sha256", o.secret ?? webhookSecret).update(`${t}.${payload}`).digest("hex");
    const res = await fetch(webhookUrl, { method: "POST", headers: { "content-type": "application/json", "stripe-signature": `t=${t},v1=${sig}` }, body: payload });
    return { status: res.status, json: (await res.json().catch(() => ({}))) as Obj };
  }

  function priceOf(li: Obj): Obj {
    if (li.price) return prices.get(li.price) ?? { id: li.price, unit_amount: 0, recurring: { interval: "month" }, metadata: {} };
    const pd = li.price_data ?? {};
    return { id: rid("price"), unit_amount: Number(pd.unit_amount) || 0, currency: pd.currency, recurring: pd.recurring ?? null, metadata: {}, lookup_key: null };
  }
  function periodFor(sub: Obj) {
    const interval = sub.items.data[0]?.price?.recurring?.interval === "year" ? 365 : 30;
    const now = Math.floor(Date.now() / 1000);
    sub.current_period_start = now;
    sub.current_period_end = now + interval * 86400;
  }
  const subTotal = (sub: Obj) => sub.items.data.reduce((s: number, it: Obj) => s + (it.price.unit_amount || 0) * (it.quantity || 1), 0);

  async function pay(sessionId: string) {
    const s = sessions.get(sessionId);
    if (!s) throw new Error(`no session ${sessionId}`);
    if (s.payment_status === "paid") return s;
    s.payment_status = "paid";
    s.status = "complete";
    s.customer = s.customer || rid("cus");
    s.customer_details = { email: s.customer_email || "client@example.com" };
    if (s.mode === "subscription") {
      const sub: Obj = {
        id: rid("sub"),
        object: "subscription",
        status: "active",
        customer: s.customer,
        cancel_at_period_end: false,
        metadata: s.subscription_data?.metadata ?? {},
        items: { data: s._lines.map((l: Obj) => ({ id: rid("si"), quantity: l.quantity, price: l.price })) },
      };
      periodFor(sub);
      subscriptions.set(sub.id, sub);
      s.subscription = sub.id;
      await send("customer.subscription.created", sub);
      await send("checkout.session.completed", pub(s));
      await send("invoice.paid", { id: rid("in"), object: "invoice", subscription: sub.id, billing_reason: "subscription_create", amount_paid: subTotal(sub), amount_due: subTotal(sub), subscription_details: { metadata: sub.metadata } });
    } else {
      const pi: Obj = { id: rid("pi"), object: "payment_intent", status: "succeeded", amount: s.amount_total, amount_refunded: 0, metadata: s.payment_intent_data?.metadata ?? {}, payment_method_types: ["card"], account: s._account };
      intents.set(pi.id, pi);
      s.payment_intent = pi.id;
      await send("checkout.session.completed", pub(s), { account: s._account || undefined });
      await send("payment_intent.succeeded", pi, { account: s._account || undefined });
    }
    return s;
  }
  const pub = (s: Obj) => Object.fromEntries(Object.entries(s).filter(([k]) => !k.startsWith("_")));

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url || "/", "http://x");
    let raw = "";
    for await (const c of req) raw += c;
    const json = (code: number, body: Obj) => {
      res.writeHead(code, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    const fail = (code: number, message: string) => json(code, { error: { message, type: "invalid_request_error" } });
    const path = url.pathname;
    const method = req.method || "GET";

    // ---- test helpers and the pretend hosted pages
    if (path.startsWith("/__test/pay/")) return json(200, pub(await pay(path.split("/").pop()!)));
    if (path.startsWith("/pay/")) {
      const s = await pay(path.split("/").pop()!).catch(() => null);
      if (!s) return fail(404, "No such session");
      res.writeHead(302, { location: String(s.success_url).replace("{CHECKOUT_SESSION_ID}", s.id) });
      return res.end();
    }
    if (path.startsWith("/portal/")) {
      res.writeHead(200, { "content-type": "text/html" });
      return res.end("<h1>Fake Stripe billing portal</h1>");
    }

    // ---- PayPal sandbox stand-in
    if (path === "/v1/oauth2/token") return json(200, { access_token: "fake-paypal-token" });
    if (path === "/v2/checkout/orders" && method === "POST") {
      const b = JSON.parse(raw || "{}");
      const id = rid("PP").toUpperCase();
      paypalOrders.set(id, b);
      return json(201, { id, status: "CREATED", links: [{ rel: "approve", href: `${base}/paypal/approve/${id}` }] });
    }
    const cap = path.match(/^\/v2\/checkout\/orders\/([^/]+)\/capture$/);
    if (cap && method === "POST") {
      const o = paypalOrders.get(cap[1]);
      if (!o) return json(404, { name: "RESOURCE_NOT_FOUND" });
      const unit = o.purchase_units?.[0] ?? {};
      return json(201, { id: cap[1], status: "COMPLETED", purchase_units: [{ custom_id: unit.custom_id, payments: { captures: [{ id: rid("CAP").toUpperCase(), custom_id: unit.custom_id, amount: unit.amount }] } }] });
    }

    // ---- Stripe API
    if (!path.startsWith("/v1/")) return fail(404, "Not found");
    const auth = req.headers.authorization || "";
    if (!/^Bearer (sk|rk)_test_/.test(auth)) return fail(401, "Invalid API Key provided");
    const account = String(req.headers["stripe-account"] || "");
    const params = method === "POST" ? parseForm(raw) : parseForm(url.search.slice(1));
    const p = path.slice(4);
    calls.push({ method, path: p, params, account });

    if (p === "checkout/sessions" && method === "POST") {
      const lines = list(params.line_items).map((li) => ({ quantity: Number(li.quantity) || 1, price: priceOf(li) }));
      const amount = lines.reduce((s, l) => s + l.price.unit_amount * l.quantity, 0);
      if (!params.success_url) return fail(400, "Missing required param: success_url");
      if (params.mode === "payment" && amount < 50) return fail(400, "Amount must be at least $0.50 usd");
      const id = rid("cs_test");
      const s: Obj = {
        id,
        object: "checkout.session",
        mode: params.mode,
        status: "open",
        payment_status: "unpaid",
        amount_total: amount,
        currency: String(lines[0]?.price?.currency || "usd").toLowerCase(),
        url: `${base}/pay/${id}`,
        success_url: params.success_url,
        cancel_url: params.cancel_url,
        metadata: params.metadata ?? {},
        client_reference_id: params.client_reference_id ?? null,
        customer: params.customer ?? null,
        customer_email: params.customer_email ?? null,
        payment_intent: null,
        subscription: null,
        payment_intent_data: params.payment_intent_data,
        subscription_data: params.subscription_data,
        _lines: lines,
        _account: account,
      };
      sessions.set(id, s);
      return json(200, pub(s));
    }
    let m = p.match(/^checkout\/sessions\/([^/]+)$/);
    if (m && method === "GET") {
      const s = sessions.get(decodeURIComponent(m[1]));
      return s ? json(200, pub(s)) : fail(404, `No such checkout.session: ${m[1]}`);
    }

    if (p === "refunds" && method === "POST") {
      const pi = intents.get(params.payment_intent);
      if (!pi) return fail(404, `No such payment_intent: ${params.payment_intent}`);
      if ((pi.account || "") !== account) return fail(404, `No such payment_intent: ${params.payment_intent}`);
      const amount = params.amount ? Number(params.amount) : pi.amount - pi.amount_refunded;
      if (amount <= 0 || amount > pi.amount - pi.amount_refunded) return fail(400, "Refund amount is greater than the unrefunded amount on this charge");
      pi.amount_refunded += amount;
      const r = { id: rid("re"), object: "refund", amount, payment_intent: pi.id, status: "succeeded", metadata: params.metadata ?? {} };
      refunds.push(r);
      // Stripe sends charge.refunded shortly after; do it once this response is out.
      setTimeout(() => void send("charge.refunded", { id: rid("ch"), object: "charge", payment_intent: pi.id, amount: pi.amount, amount_refunded: pi.amount_refunded, refunded: pi.amount_refunded >= pi.amount }, { account: account || undefined }).catch(() => undefined), 50);
      return json(200, r);
    }

    m = p.match(/^products\/([^/]+)$/);
    if (m && method === "GET") return products.has(m[1]) ? json(200, products.get(m[1])!) : fail(404, `No such product: ${m[1]}`);
    if (p === "products" && method === "POST") {
      const prod = { id: params.id || rid("prod"), object: "product", name: params.name };
      products.set(prod.id, prod);
      return json(200, prod);
    }
    if (p === "prices" && method === "GET") {
      const keys = list(params.lookup_keys);
      return json(200, { object: "list", data: Array.from(prices.values()).filter((x) => keys.includes(x.lookup_key)) });
    }
    if (p === "prices" && method === "POST") {
      const price = { id: rid("price"), object: "price", product: params.product, unit_amount: Number(params.unit_amount), currency: params.currency, recurring: params.recurring ?? null, lookup_key: params.lookup_key ?? null, metadata: params.metadata ?? {} };
      prices.set(price.id, price);
      return json(200, price);
    }

    m = p.match(/^subscriptions\/([^/]+)$/);
    if (m) {
      const sub = subscriptions.get(m[1]);
      if (!sub) return fail(404, `No such subscription: ${m[1]}`);
      if (method === "GET") return json(200, sub);
      if (method === "POST") {
        if (params.cancel_at_period_end !== undefined) sub.cancel_at_period_end = params.cancel_at_period_end === "true";
        for (const it of list(params.items)) {
          const have = it.id ? sub.items.data.find((x: Obj) => x.id === it.id) : null;
          if (have && it.deleted === "true") sub.items.data = sub.items.data.filter((x: Obj) => x.id !== it.id);
          else if (have) {
            if (it.price) have.price = prices.get(it.price) ?? have.price;
            if (it.quantity) have.quantity = Number(it.quantity);
          } else if (it.price) sub.items.data.push({ id: rid("si"), quantity: Number(it.quantity) || 1, price: prices.get(it.price) });
        }
        sub._proration = params.proration_behavior || sub._proration;
        setTimeout(() => void send("customer.subscription.updated", pub(sub)).catch(() => undefined), 50);
        return json(200, pub(sub));
      }
    }

    if (p === "billing_portal/sessions" && method === "POST") {
      if (!params.customer) return fail(400, "Missing required param: customer");
      return json(200, { id: rid("bps"), url: `${base}/portal/${params.customer}` });
    }
    if (p === "balance") return json(200, { available: [{ amount: 125000, currency: "usd" }], instant_available: [{ amount: 90000, currency: "usd" }], pending: [{ amount: 4000, currency: "usd" }] });
    if (p === "payouts" && method === "POST") {
      const amount = Number(params.amount);
      if (!(amount > 0)) return fail(400, "Invalid positive integer");
      if (amount > (params.method === "instant" ? 90000 : 125000)) return fail(400, "You have insufficient funds in your Stripe account for this payout");
      const po = { id: rid("po"), object: "payout", amount, method: params.method || "standard", status: params.method === "instant" ? "paid" : "pending", arrival_date: Math.floor(Date.now() / 1000) + (params.method === "instant" ? 60 : 2 * 86400), account };
      payouts.push(po);
      return json(200, po);
    }
    if (p === "terminal/connection_tokens" && method === "POST") return json(200, { object: "terminal.connection_token", secret: `pst_test_${randomBytes(12).toString("hex")}`, location: params.location ?? null });
    if (p === "terminal/locations" && method === "POST") {
      if (!params.address?.line1 || !params.address?.country) return fail(400, "Missing required param: address");
      return json(200, { id: rid("tml"), object: "terminal.location", display_name: params.display_name, address: params.address });
    }
    if (p === "payment_intents" && method === "POST") {
      const pi: Obj = { id: rid("pi"), object: "payment_intent", status: "requires_payment_method", amount: Number(params.amount), amount_refunded: 0, metadata: params.metadata ?? {}, payment_method_types: list(params.payment_method_types), client_secret: `pi_secret_${randomBytes(8).toString("hex")}`, account };
      intents.set(pi.id, pi);
      return json(200, pi);
    }
    if (p === "tax/forms" && method === "GET") {
      return json(200, { object: "list", data: [{ id: "taxform_fake_2025", type: "us_1099_k", us_1099_k: { reporting_year: 2025 }, filing_statuses: [{ value: "filed" }], payee: params.payee }] });
    }
    return fail(404, `Unrecognized request URL (${method}: /v1/${p})`);
  });

  await new Promise<void>((r) => server.listen(opts.port ?? 0, "127.0.0.1", r));
  const port = (server.address() as { port: number }).port;
  base = `http://127.0.0.1:${port}`;

  return {
    port,
    base,
    calls,
    sessions,
    subscriptions,
    refunds,
    payouts,
    events,
    pay,
    send,
    async failPayment(sessionId) {
      const s = sessions.get(sessionId);
      if (!s) throw new Error(`no session ${sessionId}`);
      await send("payment_intent.payment_failed", { id: rid("pi"), object: "payment_intent", status: "requires_payment_method", metadata: s.payment_intent_data?.metadata ?? {}, last_payment_error: { message: "Your card was declined." } });
    },
    async dispute(paymentIntent, amount) {
      await send("charge.dispute.created", { id: rid("dp"), object: "dispute", payment_intent: paymentIntent, charge: rid("ch"), amount, reason: "fraudulent", status: "needs_response" });
    },
    async renew(subscriptionId, ok = true) {
      const sub = subscriptions.get(subscriptionId);
      if (!sub) throw new Error(`no subscription ${subscriptionId}`);
      if (ok) {
        periodFor(sub);
        await send("customer.subscription.updated", pub(sub));
      }
      await send(ok ? "invoice.paid" : "invoice.payment_failed", { id: rid("in"), object: "invoice", subscription: sub.id, billing_reason: "subscription_cycle", amount_paid: ok ? subTotal(sub) : 0, amount_due: subTotal(sub), subscription_details: { metadata: sub.metadata } });
    },
    async endSubscription(subscriptionId) {
      const sub = subscriptions.get(subscriptionId);
      if (!sub) throw new Error(`no subscription ${subscriptionId}`);
      sub.status = "canceled";
      await send("customer.subscription.deleted", pub(sub));
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

// Stand-alone mode.
if (process.argv[1] && /fake-stripe\.ts$/.test(process.argv[1])) {
  startFakeStripe({ port: Number(process.argv[2]) || 4242 }).then((f) => console.log(`Fake Stripe listening on ${f.base}`));
}
