"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

// A QR code for a payment page. The photographer shows it on their phone or
// laptop, the client scans it with their own phone and pays there by card,
// Apple Pay or Google Pay. Nothing is marked paid until the payment lands.
export function PayQr({ path, title, note, onClose }: { path: string; title: string; note?: string; onClose: () => void }) {
  const [src, setSrc] = useState("");
  const [url, setUrl] = useState("");
  useEffect(() => {
    const full = path.startsWith("http") ? path : `${window.location.origin}${path}`;
    setUrl(full);
    QRCode.toDataURL(full, { width: 520, margin: 2, errorCorrectionLevel: "M" })
      .then(setSrc)
      .catch(() => setSrc(""));
  }, [path]);
  return (
    <div className="fixed inset-0 z-[80] bg-black/60 flex items-center justify-center p-4" role="dialog" aria-modal="true" aria-label={title}>
      <div className="bg-white text-ink rounded-xl w-full max-w-sm p-6 text-center space-y-3">
        <h3 className="font-display text-xl">{title}</h3>
        <p className="text-sm text-neutral-600">Ask your client to scan this with their phone camera. They pay on their own phone.</p>
        {src ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={src} alt="QR code for the payment page" className="mx-auto w-64 h-64" />
        ) : (
          <div className="mx-auto w-64 h-64 bg-neutral-100 rounded animate-pulse" />
        )}
        {note ? <p className="text-xs text-neutral-500">{note}</p> : null}
        <p className="text-xs text-neutral-500 break-all">{url}</p>
        <div className="flex gap-2">
          <button type="button" className="btn-secondary flex-1 min-h-[44px]" onClick={() => navigator.clipboard?.writeText(url)}>
            Copy link
          </button>
          <button type="button" className="btn-primary flex-1 min-h-[44px]" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
}
