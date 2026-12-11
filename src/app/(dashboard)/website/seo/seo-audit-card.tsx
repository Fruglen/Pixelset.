import Link from "next/link";
import type { AuditIssue } from "@/lib/seo-audit";

// Website batch 2 (W44): SEO check results with a fix link for each issue.
const LEVEL: Record<AuditIssue["level"], { label: string; cls: string }> = {
  error: { label: "Fix first", cls: "bg-red-50 text-red-700" },
  warning: { label: "Improve", cls: "bg-amber-50 text-amber-700" },
  tip: { label: "Tip", cls: "bg-neutral-100 text-neutral-600" },
};

export function SeoAuditCard({ score, issues, checked }: { score: number; issues: AuditIssue[]; checked: number }) {
  const tone = score >= 85 ? "text-emerald-700" : score >= 60 ? "text-amber-700" : "text-red-700";
  return (
    <section className="card p-4 sm:p-5" id="seo-check" data-seo-score={score}>
      <div className="flex items-start gap-4 flex-wrap">
        <div className={`text-4xl font-medium ${tone}`}>{score}</div>
        <div className="flex-1 min-w-[12rem]">
          <h2 className="font-medium">SEO check</h2>
          <p className="text-sm text-neutral-500">
            {issues.length === 0
              ? `All ${checked} checks pass on your draft. Nice work.`
              : `${issues.length} thing${issues.length === 1 ? "" : "s"} to look at, from ${checked} checks on your draft site. Each has a link to fix it.`}
          </p>
        </div>
      </div>
      {issues.length ? (
        <ul className="mt-4 divide-y divide-neutral-100" data-seo-issues>
          {issues.slice(0, 40).map((i) => (
            <li key={i.id} className="py-3 flex flex-wrap items-start gap-x-3 gap-y-2" data-issue={i.id}>
              <span className={`text-[10px] uppercase tracking-wider rounded px-1.5 py-0.5 mt-0.5 ${LEVEL[i.level].cls}`}>{LEVEL[i.level].label}</span>
              <div className="flex-1 min-w-[12rem]">
                <p className="text-sm font-medium">{i.title}</p>
                <p className="text-xs text-neutral-500 mt-0.5">{i.detail}</p>
              </div>
              <Link href={i.fixHref} className="btn-secondary !py-1.5 !px-3 text-xs min-h-[44px] inline-flex items-center">
                {i.fixLabel}
              </Link>
            </li>
          ))}
        </ul>
      ) : null}
      {issues.length > 40 ? <p className="text-xs text-neutral-500 mt-2">and {issues.length - 40} more</p> : null}
    </section>
  );
}
