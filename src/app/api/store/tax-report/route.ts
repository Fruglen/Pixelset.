import { NextRequest, NextResponse } from "next/server";
import { getCurrentUser } from "@/lib/auth";
import { taxPeriod, taxReport, taxReportCsv } from "@/lib/store-tax";

// Store build (S50): the tax report as a spreadsheet (CSV), or JSON with ?format=json.
export async function GET(req: NextRequest) {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const q = req.nextUrl.searchParams;
  const from = q.get("from") ?? "";
  const to = q.get("to") ?? "";
  const ok = /^\d{4}-\d{2}-\d{2}$/.test(from) && /^\d{4}-\d{2}-\d{2}$/.test(to);
  const range = ok ? { from: new Date(`${from}T00:00:00`), to: new Date(new Date(`${to}T00:00:00`).getTime() + 86400000), label: `${from}_${to}` } : taxPeriod(q.get("period") ?? "this-quarter");
  const report = await taxReport(user.id, range.from, range.to);
  if (q.get("format") === "json") return NextResponse.json(report);
  return new NextResponse(taxReportCsv(report), {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="tax-report-${range.label.toLowerCase().replace(/[^a-z0-9_-]+/g, "-")}.csv"`,
    },
  });
}
