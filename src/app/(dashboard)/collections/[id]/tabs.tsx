"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";

export function CollectionTabs({ id }: { id: string }) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const base = `/collections/${id}`;
  // GLE-221: Pixieset's four tabs — Photos / Design / Settings / Activities.
  // Design and Settings share the settings route; Design lands on ?view=design.
  const onSettings = pathname === `${base}/settings`;
  const designActive = onSettings && searchParams.get("view") === "design";
  const tabs = [
    { href: base, label: "Photos", active: pathname === base },
    { href: `${base}/settings?view=design`, label: "Design", active: designActive },
    { href: `${base}/settings`, label: "Settings", active: onSettings && !designActive },
    { href: `${base}/activities`, label: "Activities", active: pathname === `${base}/activities` },
  ];
  return (
    // Mobile fix 2026-12-10: the tab row scrolls sideways instead of
    // squeezing or wrapping on narrow screens.
    <nav className="flex gap-6 border-b border-neutral-200 mt-4 overflow-x-auto">
      {tabs.map((t) => (
        <Link
          key={t.label}
          href={t.href}
          className={`pb-2 text-sm whitespace-nowrap shrink-0 ${t.active ? "tab-active" : "tab-inactive"}`}
        >
          {t.label}
        </Link>
      ))}
    </nav>
  );
}
