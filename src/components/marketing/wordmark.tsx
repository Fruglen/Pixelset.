/** Pixora wordmark: a small aperture mark + the name in the heavy display sans. */
export function Wordmark({ tone = "ink", className = "" }: { tone?: "ink" | "light"; className?: string }) {
  const color = tone === "light" ? "#fff" : "var(--mk-ink)";
  return (
    <span className={`inline-flex items-center gap-2 ${className}`} style={{ color }}>
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none">
        <circle cx="12" cy="12" r="10.25" stroke="currentColor" strokeWidth="1.5" />
        <circle cx="12" cy="12" r="4" fill="var(--mk-accent)" />
      </svg>
      <span className="mk-serif text-[1.45rem] leading-none !tracking-[-0.04em]">Pixora</span>
    </span>
  );
}
