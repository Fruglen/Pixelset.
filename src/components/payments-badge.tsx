// Shows whether card payments are connected, in the same three words
// everywhere: "Payments not connected yet", "Connected (test mode)" or
// "Connected (live)". Server and client safe (no hooks).

export interface PaymentsStatusLite {
  connected: boolean;
  mode: "test" | "live" | null;
  label: string;
  webhookReady?: boolean;
  missing?: string[];
}

export function PaymentsBadge({ status, className = "" }: { status: PaymentsStatusLite; className?: string }) {
  const tone =
    status.mode === "live"
      ? "bg-emerald-50 text-emerald-800 border-emerald-200"
      : status.mode === "test"
        ? "bg-sky-50 text-sky-800 border-sky-200"
        : "bg-amber-50 text-amber-900 border-amber-200";
  const dot = status.mode === "live" ? "bg-emerald-500" : status.mode === "test" ? "bg-sky-500" : "bg-amber-500";
  return (
    <span data-payments-status={status.mode ?? "none"} className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-medium ${tone} ${className}`}>
      <span className={`h-2 w-2 rounded-full ${dot}`} aria-hidden />
      {status.label}
    </span>
  );
}

/** The panel a client sees on a pay page when online payment cannot be taken. */
export function PaymentsNotConnected({ children, className = "" }: { children?: React.ReactNode; className?: string }) {
  return (
    <div role="status" data-payments-status="none" className={`rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900 ${className}`}>
      <p className="font-medium">Payments not connected yet</p>
      <p className="mt-1">
        {children ?? "You can't pay online here right now, and you have not been charged. Your photographer will arrange payment with you."}
      </p>
    </div>
  );
}

/** Dashboard panel: the badge plus what is still missing, for the photographer. */
export function PaymentsStatusPanel({ status, children }: { status: PaymentsStatusLite; children?: React.ReactNode }) {
  return (
    <div className="rounded-lg border border-neutral-200 p-4 space-y-2">
      <div className="flex flex-wrap items-center gap-3">
        <PaymentsBadge status={status} />
        {status.mode === "test" ? <span className="text-xs text-neutral-500">Test mode: use Stripe test cards, no real money moves.</span> : null}
        {status.mode === "live" ? <span className="text-xs text-neutral-500">Real cards are charged.</span> : null}
      </div>
      {!status.connected ? (
        <p className="text-sm text-neutral-600">
          Card payments, Apple Pay and Google Pay start working as soon as the Stripe keys are added to the server. Until then clients see
          &ldquo;Payments not connected yet&rdquo; and nothing is ever charged or marked paid by itself.
        </p>
      ) : null}
      {status.connected && status.webhookReady === false ? (
        <p className="text-sm text-amber-800">
          One step left: the webhook secret is missing, so Pixora cannot hear from Stripe when a payment succeeds. Payments are still confirmed
          when the client returns to Pixora after paying.
        </p>
      ) : null}
      {status.missing && status.missing.length ? (
        <p className="text-xs text-neutral-500">
          Still to add on the server: <span className="font-mono">{status.missing.join(", ")}</span>. The steps are in docs/payments-setup.md.
        </p>
      ) : null}
      {children}
    </div>
  );
}
