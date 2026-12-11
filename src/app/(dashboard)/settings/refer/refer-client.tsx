"use client";

import { useState } from "react";

const STEPS = [
  { n: 1, title: "Share your link", body: "Send your referral link to photographer friends by email or social media." },
  { n: 2, title: "Your friend signs up", body: "Your friend creates an account and subscribes to a paid plan." },
  { n: 3, title: "You both get $20", body: "You each receive $20 in credit, applied to your accounts." },
];

export function ReferClient({
  link,
  summary,
  creditsReady,
}: {
  link: string;
  summary: { count: number; earnedCents: number; waitingCents: number; rows: { id: string; name: string; joined: string; status: string }[] };
  creditsReady: boolean;
}) {
  const [copied, setCopied] = useState(false);
  const shareText = "I use Pixora for my client galleries and studio. Sign up with my link:";

  async function copy() {
    try {
      await navigator.clipboard.writeText(link);
    } catch {
      const el = document.getElementById("referral-link") as HTMLInputElement | null;
      el?.select();
      document.execCommand("copy");
    }
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  }

  const mailto = `mailto:?subject=${encodeURIComponent("Get $20 off Pixora")}&body=${encodeURIComponent(`${shareText} ${link}`)}`;
  const facebook = `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent(link)}`;
  const x = `https://twitter.com/intent/tweet?text=${encodeURIComponent(shareText)}&url=${encodeURIComponent(link)}`;

  return (
    <div className="max-w-2xl space-y-8">
      <div>
        <h2 className="font-display text-2xl">Invite friends &amp; get $20</h2>
        <p className="text-sm text-neutral-600 mt-2">
          Share your referral link with friends. For every friend who signs up and subscribes to a paid plan, you earn $20 in credit.
          Credits are applied to your account automatically.
        </p>
      </div>

      <section className="space-y-3">
        <label className="label" htmlFor="referral-link">Your referral link</label>
        <div className="flex gap-2">
          <input id="referral-link" className="input" readOnly value={link} onFocus={(e) => e.target.select()} />
          <button className="btn-primary whitespace-nowrap" onClick={copy}>
            {copied ? "Copied!" : "Copy Link"}
          </button>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-neutral-500">Share Via</span>
          <a className="btn-secondary" href={mailto}>Email</a>
          <a className="btn-secondary" href={facebook} target="_blank" rel="noopener noreferrer">Facebook</a>
          <a className="btn-secondary" href={x} target="_blank" rel="noopener noreferrer">X</a>
        </div>
      </section>

      <section className="grid grid-cols-2 gap-4">
        <div className="card p-4">
          <div className="text-lg font-display">Referrals: {summary.count}</div>
        </div>
        <div className="card p-4">
          <div className="text-lg font-display">Earned: ${(summary.earnedCents / 100).toFixed(0)}</div>
          {summary.waitingCents > 0 && <p className="text-xs text-neutral-500 mt-1">${(summary.waitingCents / 100).toFixed(0)} more is waiting until you are on a paid plan.</p>}
        </div>
      </section>

      <section>
        <h3 className="text-xs font-semibold uppercase tracking-wider text-neutral-500 border-b border-neutral-200 pb-2 mb-3">Your Referrals</h3>
        {summary.rows.length === 0 ? (
          <p className="text-sm text-neutral-500">You have no referrals yet.</p>
        ) : (
          <ul className="divide-y divide-neutral-100 text-sm" data-testid="referral-list">
            {summary.rows.map((r) => (
              <li key={r.id} className="py-2">
                <p className="font-medium">{r.name}</p>
                <p className="text-neutral-600">
                  Joined {r.joined}. {r.status}
                </p>
              </li>
            ))}
          </ul>
        )}
        {!creditsReady && (
          <p className="text-xs text-neutral-500 mt-3">Payments not connected yet. Referrals are being counted, and credits are added once plan billing is switched on.</p>
        )}
      </section>

      <section>
        <h3 className="font-display text-lg mb-4">How it Works</h3>
        <ol className="grid grid-cols-1 sm:grid-cols-3 gap-4">
          {STEPS.map((s) => (
            <li key={s.n} className="card p-4">
              <div className="h-8 w-8 rounded-full bg-brand-500 text-white grid place-items-center text-sm font-semibold">{s.n}</div>
              <div className="font-medium mt-3">{s.title}</div>
              <p className="text-sm text-neutral-500 mt-1">{s.body}</p>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
