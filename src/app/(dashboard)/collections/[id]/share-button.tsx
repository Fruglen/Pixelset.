"use client";

import { useEffect, useState } from "react";
import QRCode from "qrcode";

// The "Share" header button: copy the gallery link, or show a QR code to print
// or put on a screen. For a pre-release gallery the QR code is how guests
// register at the event: they scan it, leave their email and are told when the
// photos are published (G102).
export default function ShareButton({ slug, status = "PUBLISHED" }: { slug: string; status?: string }) {
  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  const [qr, setQr] = useState("");
  const [url, setUrl] = useState("");
  const pre = status === "PRERELEASE";

  useEffect(() => {
    if (!open) return;
    const u = `${window.location.origin}/g/${slug}`;
    setUrl(u);
    QRCode.toDataURL(u, { width: 640, margin: 2 })
      .then(setQr)
      .catch(() => setQr(""));
  }, [open, slug]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy your gallery link:", url);
    }
  }
  return (
    <>
      <button type="button" onClick={() => setOpen(true)} className="btn-primary" data-testid="share-open">
        Share
      </button>
      {open && (
        <div className="fixed inset-0 bg-black/40 z-50 flex items-end sm:items-center justify-center sm:p-4" role="dialog" aria-label="Share this gallery" onClick={() => setOpen(false)}>
          <div className="bg-white rounded-t-2xl sm:rounded-xl w-full max-w-sm p-5 shadow-xl" onClick={(e) => e.stopPropagation()}>
            <div className="flex items-center justify-between mb-2">
              <h2 className="text-lg font-medium">{pre ? "Let guests register" : "Share this gallery"}</h2>
              <button className="h-11 w-11 grid place-items-center text-neutral-500" onClick={() => setOpen(false)} aria-label="Close">
                ✕
              </button>
            </div>
            <p className="text-sm text-neutral-600 mb-3">
              {pre
                ? "This gallery is in pre-release. Guests who open the link or scan the code leave their email and get a message the moment you publish."
                : status === "DRAFT"
                  ? "This gallery is still a draft, so the link only works for you until you publish."
                  : "Send the link, or print the QR code for cards and signs."}
            </p>
            <p className="text-xs break-all bg-neutral-50 rounded p-2 mb-3" data-testid="share-link">
              {url}
            </p>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            {qr ? <img src={qr} alt="QR code for this gallery" className="h-44 w-44 mx-auto border border-neutral-200 rounded" data-testid="share-qr" /> : <div className="h-44 w-44 mx-auto bg-neutral-100 rounded" />}
            <div className="flex gap-2 mt-4">
              <button className="btn-primary flex-1 min-h-[44px]" onClick={copy} aria-live="polite">
                {copied ? (
                  <>
                    <svg className="copied-check h-4 w-4" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                      <path d="M3 8.5l3.2 3.2L13 4.8" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                    Copied
                  </>
                ) : (
                  "Copy link"
                )}
              </button>
              {qr && (
                <a className="btn-secondary flex-1 min-h-[44px] inline-flex items-center justify-center" href={qr} download={`${slug}-qr.png`}>
                  Download QR
                </a>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
