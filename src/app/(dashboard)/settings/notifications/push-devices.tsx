"use client";

import { useCallback, useEffect, useState } from "react";

// D12: turn on Pixora alerts on this browser or phone, see every device that gets them, and send a test.

type Device = { id: string; platform: string; label: string; createdAt: string; lastSentAt: string | null };
type Ready = { web: boolean; ios: boolean; android: boolean };

function keyBytes(b64: string) {
  const pad = "=".repeat((4 - (b64.length % 4)) % 4);
  const raw = atob((b64 + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

function isIos() {
  return typeof navigator !== "undefined" && /iPhone|iPad|iPod/.test(navigator.userAgent);
}
function isHomeScreenApp() {
  if (typeof window === "undefined") return false;
  return window.matchMedia?.("(display-mode: standalone)").matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
}

const PLATFORM_NAME: Record<string, string> = { WEB: "Browser", IOS: "iPhone app", ANDROID: "Android app" };

async function saveSubscription(sub: PushSubscription): Promise<string> {
  const res = await fetch("/api/push/devices", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(sub.toJSON()),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || "Could not turn on alerts here.");
  return data.device?.id || "";
}

export function PushDevices() {
  const [devices, setDevices] = useState<Device[]>([]);
  const [ready, setReady] = useState<Ready | null>(null);
  const [support, setSupport] = useState<"checking" | "yes" | "no" | "ios-home">("checking");
  const [thisId, setThisId] = useState<string>("");
  const [permission, setPermission] = useState<string>("default");
  const [busy, setBusy] = useState("");
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/push/devices", { cache: "no-store" });
    if (!res.ok) return;
    const data = await res.json();
    setDevices(data.devices || []);
    setReady(data.ready || null);
  }, []);

  useEffect(() => {
    load();
    const ok = typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;
    if (!ok) {
      setSupport(isIos() && !isHomeScreenApp() ? "ios-home" : "no");
      return;
    }
    setSupport("yes");
    setPermission(Notification.permission);
    // If this browser already has a subscription, register it again: that links it to
    // whoever is signed in now and tells us which row in the list is this device.
    navigator.serviceWorker
      .getRegistration("/")
      .then((reg) => reg?.pushManager.getSubscription())
      .then(async (sub) => {
        if (!sub || Notification.permission !== "granted") return;
        const id = await saveSubscription(sub);
        if (id) {
          setThisId(id);
          load();
        }
      })
      .catch(() => {});
  }, [load]);

  async function turnOn() {
    setBusy("on");
    setMsg(null);
    try {
      const perm = await Notification.requestPermission();
      setPermission(perm);
      if (perm !== "granted") {
        setMsg({ ok: false, text: "Alerts are blocked for this site. Allow notifications in your browser settings, then try again." });
        return;
      }
      const reg = await navigator.serviceWorker.register("/push-sw.js", { scope: "/" });
      await navigator.serviceWorker.ready;
      const { publicKey } = await (await fetch("/api/push/key")).json();
      let sub = await reg.pushManager.getSubscription();
      if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
      setThisId(await saveSubscription(sub));
      setMsg({ ok: true, text: "Alerts are on for this device." });
      await load();
    } catch (e) {
      const text = e instanceof Error && e.message.startsWith("This") ? e.message : "This browser would not turn on alerts. Try again, or use another browser.";
      setMsg({ ok: false, text });
    } finally {
      setBusy("");
    }
  }

  async function remove(d: Device) {
    setBusy(d.id);
    await fetch("/api/push/devices", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: d.id }) });
    if (d.id === thisId) {
      // Removing this browser also stops its subscription, so it does not come back on the next visit.
      const reg = await navigator.serviceWorker?.getRegistration("/").catch(() => undefined);
      const sub = await reg?.pushManager.getSubscription();
      await sub?.unsubscribe().catch(() => {});
      setThisId("");
    }
    setBusy("");
    await load();
  }

  async function test() {
    setBusy("test");
    setMsg(null);
    const res = await fetch("/api/push/test", { method: "POST" });
    const data = await res.json().catch(() => ({}));
    setBusy("");
    if (data.sent > 0) setMsg({ ok: true, text: `Test alert sent to ${data.sent} device${data.sent === 1 ? "" : "s"}.` });
    else setMsg({ ok: false, text: data.error || data.results?.find((r: { error?: string }) => r.error)?.error || "The test alert did not go through." });
    await load();
  }

  const onHere = !!thisId && permission === "granted" && devices.some((d) => d.id === thisId);

  return (
    <div className="mt-4 rounded-lg border border-neutral-200 p-4 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-medium text-neutral-900">Alerts on your devices</p>
          <p className="text-xs text-neutral-500">Bookings, payments, messages and the rest, as they happen.</p>
        </div>
        {support === "yes" && !onHere ? (
          <button className="btn-primary min-h-[44px]" onClick={turnOn} disabled={busy === "on"}>
            {busy === "on" ? "Turning on..." : "Turn on alerts here"}
          </button>
        ) : null}
        {support === "yes" && onHere ? <span className="text-sm text-brand-700">On for this device</span> : null}
      </div>

      {support === "ios-home" ? (
        <p className="text-sm text-neutral-700">
          On iPhone and iPad, alerts work once Pixora is on your Home Screen. In Safari tap Share, then Add to Home Screen, open Pixora from there and come back to this page.
        </p>
      ) : null}
      {support === "no" ? <p className="text-sm text-neutral-700">This browser cannot show alerts. Chrome, Edge, Firefox and Safari can.</p> : null}

      {devices.length > 0 ? (
        <ul className="divide-y divide-neutral-100">
          {devices.map((d) => (
            <li key={d.id} className="flex items-center justify-between gap-3 py-2">
              <div className="min-w-0">
                <p className="text-sm text-neutral-800 truncate">
                  {d.label || PLATFORM_NAME[d.platform] || "Device"}
                  {d.id === thisId ? " (this device)" : ""}
                </p>
                <p className="text-xs text-neutral-500">
                  {PLATFORM_NAME[d.platform] || d.platform}
                  {d.lastSentAt ? ` · last alert ${new Date(d.lastSentAt).toLocaleDateString()}` : ""}
                  {ready && d.platform === "IOS" && !ready.ios ? " · waiting for the Apple key on the server" : ""}
                  {ready && d.platform === "ANDROID" && !ready.android ? " · waiting for the Firebase key on the server" : ""}
                </p>
              </div>
              <button className="btn-secondary min-h-[44px] min-w-[44px]" onClick={() => remove(d)} disabled={busy === d.id}>
                Remove
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <p className="text-sm text-neutral-500">No devices get alerts yet.</p>
      )}

      {devices.length > 0 ? (
        <button className="btn-secondary min-h-[44px]" onClick={test} disabled={busy === "test"}>
          {busy === "test" ? "Sending..." : "Send a test alert"}
        </button>
      ) : null}
      {msg ? <p className={`text-sm ${msg.ok ? "text-brand-600" : "text-red-600"}`}>{msg.text}</p> : null}
    </div>
  );
}
