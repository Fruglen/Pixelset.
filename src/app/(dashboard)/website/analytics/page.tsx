import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { RANGES, siteReport } from "@/lib/site-analytics";

export const dynamic = "force-dynamic";

// Website batch 2 (W55): built in visitor statistics, no cookies.
export default async function WebsiteAnalyticsPage(props: { searchParams: Promise<{ days?: string }> }) {
  const searchParams = await props.searchParams;
  const user = await getCurrentUser();
  if (!user) redirect("/login");
  const website = await db.website.findUnique({ where: { userId: user.id }, select: { id: true, publishedAt: true } });
  if (!website) redirect("/website");
  const days = parseInt(searchParams.days ?? "30", 10);
  const r = await siteReport(website.id, days);
  const max = Math.max(1, ...r.series.map((s) => s.views));
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString(undefined, { day: "numeric", month: "short", timeZone: "UTC" });

  return (
    <div className="max-w-4xl space-y-6" data-analytics-days={r.days}>
      <div className="flex items-start justify-between gap-3 flex-wrap">
        <div>
          <h1 className="text-xl font-medium text-neutral-900">Analytics</h1>
          <p className="text-sm text-neutral-500 mt-1 max-w-xl">
            Visits to your published site. No cookies and no stored IP addresses: each visitor counts once a day, and visitors who ask
            browsers not to be tracked are left out. Your own visits while signed in are not counted.
          </p>
        </div>
        <div className="flex gap-1.5" role="group" aria-label="Date range">
          {RANGES.map((d) => (
            <Link
              key={d}
              href={`/website/analytics?days=${d}`}
              className={`min-h-[44px] px-4 inline-flex items-center rounded text-sm border ${r.days === d ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300 text-neutral-600"}`}
            >
              {d} days
            </Link>
          ))}
        </div>
      </div>

      {!website.publishedAt ? <p className="card p-4 text-sm text-amber-700">Your site is not published yet, so there are no visits to count.</p> : null}

      <div className="grid grid-cols-2 gap-3">
        <div className="card p-4">
          <p className="text-xs uppercase tracking-wider text-neutral-500">Page views</p>
          <p className="text-3xl font-medium mt-1" data-total-views>{r.views.toLocaleString()}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs uppercase tracking-wider text-neutral-500">Visitors</p>
          <p className="text-3xl font-medium mt-1" data-total-visitors>{r.visitors.toLocaleString()}</p>
        </div>
      </div>

      <section className="card p-4">
        <p className="text-sm font-medium mb-3">Page views per day</p>
        <div className="flex items-end gap-[2px] h-40" aria-label="Page views per day">
          {r.series.map((s) => (
            <div key={s.day} className="flex-1 min-w-0 flex flex-col justify-end h-full group relative" title={`${fmt(s.day)}: ${s.views} views, ${s.visitors} visitors`}>
              <div className="bg-neutral-800 rounded-t-sm" style={{ height: `${(s.views / max) * 100}%`, minHeight: s.views ? 2 : 0 }} />
            </div>
          ))}
        </div>
        <div className="flex justify-between text-[11px] text-neutral-400 mt-1">
          <span>{fmt(r.series[0].day)}</span>
          <span>{fmt(r.series[r.series.length - 1].day)}</span>
        </div>
      </section>

      <div className="grid md:grid-cols-2 gap-4">
        <section className="card p-4">
          <p className="text-sm font-medium mb-2">Top pages</p>
          {r.topPages.length === 0 ? <p className="text-sm text-neutral-500">No visits in this period.</p> : null}
          <table className="w-full text-sm" data-top-pages>
            <tbody>
              {r.topPages.map((p) => (
                <tr key={p.path} className="border-t border-neutral-100">
                  <td className="py-2 pr-2 break-all">{p.path}</td>
                  <td className="py-2 text-right tabular-nums whitespace-nowrap">{p.views} views</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="card p-4">
          <p className="text-sm font-medium mb-2">Where visitors came from</p>
          {r.referrers.length === 0 ? <p className="text-sm text-neutral-500">No referring sites yet; visits so far were direct.</p> : null}
          <table className="w-full text-sm" data-referrers>
            <tbody>
              {r.referrers.map((x) => (
                <tr key={x.host} className="border-t border-neutral-100">
                  <td className="py-2 pr-2 break-all">{x.host}</td>
                  <td className="py-2 text-right tabular-nums whitespace-nowrap">{x.visitors} visitors</td>
                </tr>
              ))}
            </tbody>
          </table>
          {r.devices.length ? (
            <p className="text-xs text-neutral-500 mt-3">
              Devices: {r.devices.map((d) => `${d.device} ${Math.round((d.visitors / Math.max(1, r.visitors)) * 100)}%`).join(" · ")}
            </p>
          ) : null}
        </section>
      </div>
    </div>
  );
}
