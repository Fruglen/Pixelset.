import Link from "next/link";
import type { ReactNode } from "react";

/** Stripe-style hover arrow: the shaft appears and the head slides on hover. */
export function Arrow({ className = "" }: { className?: string }) {
  return (
    <svg className={`mk-arrow ${className}`} width="11" height="11" viewBox="0 0 10 10" fill="none" aria-hidden="true">
      <path className="mk-arrow-line" d="M0 5h7" stroke="currentColor" strokeWidth="1.6" />
      <path className="mk-arrow-head" d="M1 1l4 4-4 4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** A heading whose lines slide up from a mask, one after another (Apple). */
export function Lines({
  lines,
  as: Tag = "h2",
  className = "",
  id,
}: {
  lines: ReactNode[];
  as?: "h1" | "h2" | "h3" | "p";
  className?: string;
  id?: string;
}) {
  return (
    <Tag id={id} className={`mk-lines ${className}`}>
      {lines.map((l, i) => (
        <span key={i}>
          <span>{l}</span>
        </span>
      ))}
    </Tag>
  );
}

export function CTA({ href, children, tone = "dark", className = "" }: { href: string; children: ReactNode; tone?: "dark" | "ghost" | "light" | "red"; className?: string }) {
  return (
    <Link href={href} className={`mk-btn mk-btn-${tone} ${className}`}>
      {children}
      <Arrow />
    </Link>
  );
}

export const px = (id: string) => `/marketing/px/${id}.webp`;
