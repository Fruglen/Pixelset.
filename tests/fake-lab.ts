// A local stand-in for WHCC and for Stripe Tax, used by tests/e2e-store.test.ts.
// It only listens on 127.0.0.1 and never talks to a real service.
import http from "node:http";

export interface FakeLab {
  calls: { method: string; url: string; headers: http.IncomingHttpHeaders; body: Record<string, any>; raw: string }[];
  submissions: Record<string, { status: string; confirmationId: string }>;
  close(): Promise<void>;
}

export async function startFakeLab(port: number): Promise<FakeLab> {
  const calls: FakeLab["calls"] = [];
  const submissions: FakeLab["submissions"] = {};
  let n = 0;
  const server = http.createServer((req, res) => {
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", () => {
      let body: Record<string, any> = {};
      try {
        body = raw ? JSON.parse(raw) : {};
      } catch {
        body = Object.fromEntries(new URLSearchParams(raw)); // Stripe sends forms
      }
      const url = req.url ?? "";
      calls.push({ method: req.method ?? "", url, headers: req.headers, body, raw });
      res.setHeader("Content-Type", "application/json");
      const send = (code: number, data: unknown) => {
        res.statusCode = code;
        res.end(JSON.stringify(data));
      };
      // ---- Stripe Tax
      if (url === "/v1/tax/calculations") return send(200, { id: `taxcalc_${++n}`, tax_amount_exclusive: 206 });
      if (url === "/v1/tax/transactions/create_from_calculation") return send(200, { id: `tax_txn_${++n}` });
      if (url.startsWith("/v1/")) {
        // ---- WHCC
        if (url.startsWith("/v1/catalog/products/")) return send(200, { configuration: { fields: [{ name: "color_correction", options: [{ value: "no" }, { value: "yes" }] }] } });
        if (url === "/v1/commerce/configured-products" && req.method === "POST") return send(200, { items: (body.configuredProducts as unknown[]).map((_, i) => ({ configuredProductId: `cp_${n}_${i}`, status: "ready" })) });
        if (url === "/v1/commerce/submissions" && req.method === "POST") {
          const id = `sub_${++n}`;
          submissions[id] = { status: "placed", confirmationId: `conf_${n}` };
          return send(202, { id, status: "submitting", totalPrice: { value: "12.50" } });
        }
        const m = /^\/v1\/commerce\/submissions\/([^/?]+)/.exec(url);
        if (m && submissions[m[1]]) return send(200, { id: m[1], status: submissions[m[1]].status, orders: [{ confirmationId: submissions[m[1]].confirmationId, status: submissions[m[1]].status }] });
      }
      send(404, { error: { message: "not found" } });
    });
  });
  await new Promise<void>((r) => server.listen(port, "127.0.0.1", r));
  return { calls, submissions, close: () => new Promise((r) => server.close(() => r())) };
}
