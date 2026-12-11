"use client";

import { useEffect, useState } from "react";
import Link from "next/link";

// Plans build 2026-12-11 (P21): the cookie notice, and the gate that keeps
// analytics switched off until a visitor says yes.
//
// Pixora itself only sets the cookies needed to work (staying signed in,
// remembering a gallery password, the shopping cart). Those need no consent.
// A photographer can add Google Analytics or a Meta Pixel to their galleries
// and website; those load only after the visitor chooses "Allow analytics".
// The choice is remembered for six months and can be changed at any time from
// the "Cookie choices" link on the privacy page.

const NAME = "pxl_cookies";
const EVENT = "pxl-cookie-choice";
type Choice = "all" | "needed" | "";

function readChoice(): Choice {
  if (typeof document === "undefined") return "";
  const m = document.cookie.match(/(?:^|; )pxl_cookies=(all|needed)/);
  return (m?.[1] as Choice) ?? "";
}

function saveChoice(choice: "all" | "needed") {
  document.cookie = `${NAME}=${choice}; path=/; max-age=${60 * 60 * 24 * 182}; samesite=lax${window.location.protocol === "https:" ? "; secure" : ""}`;
  window.dispatchEvent(new CustomEvent(EVENT, { detail: choice }));
}

function useChoice(): Choice | null {
  // null until the browser has been asked, so nothing loads during the first paint.
  const [choice, setChoice] = useState<Choice | null>(null);
  useEffect(() => {
    setChoice(readChoice());
    const on = () => setChoice(readChoice());
    window.addEventListener(EVENT, on);
    return () => window.removeEventListener(EVENT, on);
  }, []);
  return choice;
}

/** Renders its children (analytics scripts) only after the visitor allowed analytics. */
export function AnalyticsConsent({ children }: { children: React.ReactNode }) {
  const choice = useChoice();
  return choice === "all" ? <>{children}</> : null;
}

/** Shown on pages that would load analytics, until the visitor chooses. */
export function CookieNotice() {
  const choice = useChoice();
  const [reopened, setReopened] = useState(false);
  // Two analytics tags on one page still show one notice.
  const [mine, setMine] = useState(false);
  useEffect(() => {
    const w = window as unknown as { __pxlCookieNotice?: boolean };
    if (w.__pxlCookieNotice) return;
    w.__pxlCookieNotice = true;
    setMine(true);
    const open = () => setReopened(true);
    window.addEventListener("pxl-cookie-open", open);
    return () => {
      w.__pxlCookieNotice = false;
      window.removeEventListener("pxl-cookie-open", open);
    };
  }, []);
  if (!mine || choice === null) return null;
  if (choice !== "" && !reopened) return null;
  const pick = (c: "all" | "needed") => {
    saveChoice(c);
    setReopened(false);
  };
  return (
    <div role="dialog" aria-label="Cookie choices" data-testid="cookie-notice" className="fixed inset-x-0 bottom-0 z-[90] p-3 sm:p-4 pointer-events-none">
      <div className="pointer-events-auto mx-auto max-w-2xl rounded-xl border border-neutral-200 bg-white text-neutral-900 shadow-lg p-4 text-sm">
        <p>
          This site uses the cookies it needs to work. With your OK it also uses analytics cookies to see how pages are used.{" "}
          <Link href="/legal/privacy#cookies" className="underline">
            What this means
          </Link>
        </p>
        <div className="mt-3 flex flex-col sm:flex-row gap-2">
          <button type="button" onClick={() => pick("needed")} className="min-h-[44px] px-4 rounded-lg border border-neutral-300 font-medium">
            Only what is needed
          </button>
          <button type="button" onClick={() => pick("all")} className="min-h-[44px] px-4 rounded-lg bg-neutral-900 text-white font-medium">
            Allow analytics
          </button>
        </div>
      </div>
    </div>
  );
}

/** For a page with its own cookie banner: record the visitor's answer here too. */
export function recordCookieChoice(allowAnalytics: boolean) {
  saveChoice(allowAnalytics ? "all" : "needed");
}

/** A button that brings the notice back so a visitor can change their mind. */
export function CookieChoicesButton({ className = "underline" }: { className?: string }) {
  return (
    <button type="button" className={className} onClick={() => window.dispatchEvent(new Event("pxl-cookie-open"))}>
      Cookie choices
    </button>
  );
}
