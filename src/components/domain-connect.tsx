"use client";

import { useEffect, useRef, useState } from "react";

// Account build 2026-12-11 (P12): "Connect automatically" and "Buy a new
// domain" buttons. They only show once one-click connect is switched on for
// the server (Entri keys); until then the copy-and-paste steps do the job.

type Target = "SITE" | "GALLERY";
export interface DomainConnectResult {
  finished: boolean;
  domain: string;
  status: string;
  note: string;
}

interface EntriApi {
  connectDomain?: (config: Record<string, unknown>) => void;
  showEntri?: (config: Record<string, unknown>) => void;
  purchaseDomain?: (config: Record<string, unknown>) => void;
}

const SCRIPT_SRC = "https://cdn.goentri.com/entri.js";
let scriptPromise: Promise<EntriApi> | null = null;

function loadEntri(): Promise<EntriApi> {
  const w = window as unknown as { entri?: EntriApi };
  if (w.entri) return Promise.resolve(w.entri);
  if (scriptPromise) return scriptPromise;
  scriptPromise = new Promise((resolve, reject) => {
    const s = document.createElement("script");
    s.src = SCRIPT_SRC;
    s.async = true;
    s.onload = () => (w.entri ? resolve(w.entri) : reject(new Error("load")));
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("load"));
    };
    document.head.appendChild(s);
  });
  return scriptPromise;
}

export function DomainConnect({ target, domain, onFinished }: { target: Target; domain: string; onFinished?: (r: DomainConnectResult) => void }) {
  const [ready, setReady] = useState(false);
  const [busy, setBusy] = useState<"" | "CONNECT" | "PURCHASE">("");
  const [message, setMessage] = useState<{ ok: boolean; text: string } | null>(null);
  const done = useRef<Set<string>>(new Set());

  useEffect(() => {
    let live = true;
    fetch("/api/account/domain-connect")
      .then((r) => (r.ok ? r.json() : { ready: false }))
      .then((d) => live && setReady(!!d.ready))
      .catch(() => {});
    return () => {
      live = false;
    };
  }, []);

  if (!ready) return null;

  async function finish(orderId: string, detail: unknown) {
    if (done.current.has(orderId)) return;
    done.current.add(orderId);
    const res = await fetch("/api/account/domain-connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "finish", orderId, target, result: detail }),
    });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (!res.ok) return setMessage({ ok: false, text: data.error || "Could not finish connecting the domain." });
    if (!data.finished) setMessage({ ok: false, text: "Closed before it finished. Nothing was changed at your domain company." });
    else if (data.status === "VERIFIED") setMessage({ ok: true, text: `${data.domain} is connected.` });
    else setMessage({ ok: true, text: `Records added for ${data.domain}. Most domains go live within the hour; Pixora keeps checking.` });
    onFinished?.({ finished: !!data.finished, domain: data.domain || "", status: data.status || "", note: data.note || "" });
  }

  async function start(flow: "CONNECT" | "PURCHASE") {
    setBusy(flow);
    setMessage(null);
    const res = await fetch("/api/account/domain-connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ action: "start", flow, target, domain }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      setBusy("");
      return setMessage({ ok: false, text: data.error || "Could not start." });
    }
    let entri: EntriApi;
    try {
      entri = await loadEntri();
    } catch {
      setBusy("");
      return setMessage({ ok: false, text: "The connect window could not load. Check your connection, or use the steps below." });
    }
    const orderId: string = data.orderId;
    const onClose = (e: Event) => {
      window.removeEventListener("onEntriClose", onClose);
      void finish(orderId, (e as CustomEvent).detail);
    };
    window.addEventListener("onEntriClose", onClose);
    const config = {
      ...data.config,
      onEntriClose: (detail: unknown) => {
        window.removeEventListener("onEntriClose", onClose);
        void finish(orderId, detail);
      },
    };
    if (flow === "PURCHASE" && entri.purchaseDomain) entri.purchaseDomain(config);
    else if (entri.connectDomain) entri.connectDomain(config);
    else if (entri.showEntri) entri.showEntri(config);
    else {
      setBusy("");
      setMessage({ ok: false, text: "The connect window could not load. Use the steps below." });
    }
  }

  const btn = "min-h-[44px] px-4 rounded-md text-sm font-medium border transition disabled:opacity-50";
  return (
    <div className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <button
          type="button"
          className={`${btn} bg-black text-white border-black`}
          disabled={!!busy || !domain.trim()}
          onClick={() => start("CONNECT")}
        >
          {busy === "CONNECT" ? "Opening…" : "Connect automatically"}
        </button>
        <button type="button" className={`${btn} bg-white text-black border-neutral-300`} disabled={!!busy} onClick={() => start("PURCHASE")}>
          {busy === "PURCHASE" ? "Opening…" : "Buy a new domain"}
        </button>
      </div>
      <p className="text-xs text-neutral-500">
        Connect automatically signs in to your domain company with you and adds the records, so there is nothing to copy. Buying a new domain sets it up for Pixora in the same step.
      </p>
      {message ? <p className={`text-sm ${message.ok ? "text-emerald-700" : "text-red-600"}`}>{message.text}</p> : null}
    </div>
  );
}
