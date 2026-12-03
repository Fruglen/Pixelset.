import Link from "next/link";

// GLE-215: Pixieset's two-item sub-nav shown at the top of Coupons and Gift Cards.
export function DiscountsSubnav({ active }: { active: "coupons" | "gift-cards" }) {
  const items = [
    { id: "coupons", href: "/store/coupons", label: "Coupons" },
    { id: "gift-cards", href: "/store/gift-cards", label: "Gift Cards" },
  ] as const;
  return (
    <nav className="flex gap-1 mb-6" aria-label="Discounts">
      {items.map((it) => {
        const on = it.id === active;
        return (
          <Link
            key={it.id}
            href={it.href}
            aria-current={on ? "page" : undefined}
            className={`px-3 py-1.5 rounded-md text-sm ${
              on ? "bg-neutral-100 text-neutral-900 font-medium" : "text-neutral-500 hover:text-neutral-800"
            }`}
          >
            {it.label}
          </Link>
        );
      })}
    </nav>
  );
}
