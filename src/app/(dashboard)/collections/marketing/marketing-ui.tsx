import Link from "next/link";

// GLE-210: shared bits for the Marketing pages (search box, tab row, empty state).
export function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative">
      <svg className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-neutral-400" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}>
        <circle cx="11" cy="11" r="7" />
        <path d="m20 20-3.5-3.5" />
      </svg>
      <input className="input !pl-9 !w-64" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  );
}

export function TabRow<T extends string>({ tabs, active, onChange }: { tabs: { id: T; label: string }[]; active: T; onChange: (t: T) => void }) {
  return (
    <div className="border-b border-neutral-200 flex gap-6 mb-4">
      {tabs.map((t) => (
        <button key={t.id} onClick={() => onChange(t.id)} className={`pb-2.5 text-sm whitespace-nowrap ${active === t.id ? "tab-active" : "tab-inactive"}`}>
          {t.label}
        </button>
      ))}
    </div>
  );
}

export function MarketingEmpty({
  title,
  body,
  cta,
  href,
  onClick,
}: {
  title: string;
  body: string;
  cta: string;
  href?: string;
  onClick?: () => void;
}) {
  return (
    <div className="py-20 text-center">
      <p className="text-lg font-medium text-neutral-900">{title}</p>
      <p className="text-sm text-neutral-500 mt-1">{body}</p>
      {href ? (
        <Link href={href} className="btn-primary inline-block mt-5">
          {cta}
        </Link>
      ) : (
        <button className="btn-primary mt-5" onClick={onClick}>
          {cta}
        </button>
      )}
    </div>
  );
}
