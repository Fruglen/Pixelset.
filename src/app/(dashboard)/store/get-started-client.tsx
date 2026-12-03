"use client";

import Link from "next/link";
import { useEffect, useState } from "react";

const HIDE_KEY = "pixora.store.getStarted.hidden";

function Step({
  n,
  title,
  desc,
  href,
  action,
  done,
}: {
  n: number;
  title: string;
  desc: string;
  href: string;
  action: string;
  done: boolean;
}) {
  return (
    <div className="card p-6 flex flex-col">
      <div className="flex items-center gap-2">
        <h3 className="font-medium text-neutral-900">
          {n}. {title}
        </h3>
        {done && (
          <span className="inline-flex h-5 w-5 items-center justify-center rounded-full bg-brand-500 text-white" title="Done">
            <svg className="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={3}>
              <polyline points="20 6 9 17 4 12" />
            </svg>
          </span>
        )}
      </div>
      <p className="text-sm text-neutral-500 mt-1 flex-1">{desc}</p>
      <div className="mt-5">
        <Link href={href} className={done ? "btn-secondary" : "btn-primary"}>
          {action}
        </Link>
      </div>
    </div>
  );
}

export default function GetStartedClient({ productsDone, checkoutDone }: { productsDone: boolean; checkoutDone: boolean }) {
  const [hidden, setHidden] = useState(false);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    try {
      setHidden(localStorage.getItem(HIDE_KEY) === "1");
    } catch {}
    setReady(true);
  }, []);

  function hide() {
    try {
      localStorage.setItem(HIDE_KEY, "1");
    } catch {}
    setHidden(true);
  }

  function show() {
    try {
      localStorage.removeItem(HIDE_KEY);
    } catch {}
    setHidden(false);
  }

  if (!ready) return null;

  if (hidden) {
    return (
      <div className="max-w-3xl text-sm text-neutral-500">
        The Get Started guide is hidden.{" "}
        <button type="button" onClick={show} className="underline hover:text-neutral-700">
          Show it again
        </button>
      </div>
    );
  }

  return (
    <div className="max-w-3xl">
      <div className="flex items-baseline justify-between gap-4 mb-6">
        <h1 className="text-2xl font-sans font-medium text-neutral-900">Launch your Store in 2 easy steps</h1>
        <button type="button" onClick={hide} className="text-sm text-neutral-500 hover:text-neutral-700 underline shrink-0">
          Hide this forever
        </button>
      </div>

      <div className="grid md:grid-cols-2 gap-4">
        <Step
          n={1}
          title="Review Products"
          desc="Review your price sheet and products."
          href="/store/products"
          action="Review Products"
          done={productsDone}
        />
        <Step
          n={2}
          title="Setup Checkout"
          desc="Set up how clients pay you."
          href="/store/settings#payment-methods"
          action="Setup Checkout"
          done={checkoutDone}
        />
      </div>

      <p className="text-sm text-neutral-500 mt-8">
        Need help?{" "}
        <Link href="/help?q=store" className="text-brand-600 hover:underline">
          Read our Store guide.
        </Link>
      </p>
    </div>
  );
}
