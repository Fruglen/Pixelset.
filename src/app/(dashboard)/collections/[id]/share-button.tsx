"use client";

import { useState } from "react";

// GLE-221: Pixieset's "Share" header button — copies the public gallery link.
export default function ShareButton({ slug }: { slug: string }) {
  const [copied, setCopied] = useState(false);
  async function share() {
    const url = `${window.location.origin}/g/${slug}`;
    try {
      await navigator.clipboard.writeText(url);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      window.prompt("Copy your gallery link:", url);
    }
  }
  return (
    <button type="button" onClick={share} className="btn-primary">
      {copied ? "Link copied" : "Share"}
    </button>
  );
}
