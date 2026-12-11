"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import {
  CONTACT_FIELDS,
  IMPORT_PRESETS,
  analyzeCsv,
  buildContacts,
  planImport,
  type ContactField,
  type DedupeMode,
} from "@/lib/contact-import";

interface Result {
  line: number;
  name: string;
  email: string;
  outcome: "added" | "updated" | "skipped";
  reason: string;
}

const TEMPLATE_CSV =
  "Name,Email,Phone,Company,Address,Tags,Lead source,Notes,Date added\n" +
  'Jane Doe,jane@example.com,+1 555 0100,,"12 Oak St, Austin, TX 78701","wedding, 2027",Instagram,Prefers evening calls,2026-01-15\n';

// M66: import from the studio CRM the photographer is leaving. Step 1 picks
// the file (the source is detected from its header row), step 2 shows every
// column with sample values and a field picker plus the dedupe choice and a
// live count of what will happen, step 3 shows the result row by row.
export function ContactImportDialog({
  existing,
  onClose,
}: {
  existing: { id: string; name: string; email: string }[];
  onClose: () => void;
}) {
  const router = useRouter();
  const [csv, setCsv] = useState("");
  const [fileName, setFileName] = useState("");
  const [presetId, setPresetId] = useState(""); // "" = detect
  const [mapping, setMapping] = useState<ContactField[] | null>(null);
  const [mode, setMode] = useState<DedupeMode>("skip");
  const [step, setStep] = useState<1 | 2 | 3>(1);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [summary, setSummary] = useState<{ added: number; updated: number; skipped: number; preset: string; truncated: boolean } | null>(null);
  const [results, setResults] = useState<Result[]>([]);
  const [resultFilter, setResultFilter] = useState<"all" | Result["outcome"]>("all");

  const analysis = useMemo(() => (csv.trim() ? analyzeCsv(csv, presetId || undefined) : null), [csv, presetId]);
  const activeMapping = mapping ?? analysis?.mapping ?? [];
  const plan = useMemo(() => {
    if (!analysis || !activeMapping.length) return null;
    const rows = buildContacts(analysis, activeMapping);
    const decisions = planImport(rows, existing, mode);
    return {
      add: decisions.filter((d) => d.action === "add").length,
      update: decisions.filter((d) => d.action === "update").length,
      skip: decisions.filter((d) => d.action === "skip").length,
      warnings: rows.reduce((n, r) => n + r.warnings.length, 0),
    };
  }, [analysis, activeMapping, existing, mode]);
  const hasIdentity = activeMapping.some((f) => f === "email" || f === "name" || f === "firstName" || f === "lastName");

  function onFile(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    if (f.size > 10 * 1024 * 1024) return setError("That file is over 10 MB. Split it into smaller files.");
    if (/\.(xlsx|xls|numbers)$/i.test(f.name)) return setError("Save the spreadsheet as CSV first (File, Save as / Download, CSV).");
    setError("");
    setFileName(f.name);
    const reader = new FileReader();
    reader.onload = () => {
      setCsv(String(reader.result ?? ""));
      setMapping(null);
    };
    reader.readAsText(f);
  }

  function samples(col: number): string[] {
    if (!analysis) return [];
    const out: string[] = [];
    for (const r of analysis.rows) {
      const v = (r[col] ?? "").trim();
      if (v) out.push(v.length > 40 ? `${v.slice(0, 40)}…` : v);
      if (out.length >= 2) break;
    }
    return out;
  }

  function setField(col: number, f: ContactField) {
    const next = [...activeMapping];
    // Single-value fields live in one column: clear the old one.
    if (f !== "skip" && f !== "notes" && f !== "tags") {
      next.forEach((v, i) => {
        if (v === f && i !== col) next[i] = "skip";
      });
    }
    next[col] = f;
    setMapping(next);
  }

  async function runImport() {
    if (!analysis) return;
    setBusy(true);
    setError("");
    const res = await fetch("/api/studio/contacts/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ csv, mapping: activeMapping, presetId: analysis.preset.id, mode }),
    });
    const out = await res.json().catch(() => ({}));
    setBusy(false);
    if (!res.ok) return setError(out.error ?? "Import failed");
    setSummary({ added: out.added, updated: out.updated, skipped: out.skipped, preset: out.preset, truncated: out.truncated });
    setResults(out.results ?? []);
    setStep(3);
    router.refresh();
  }

  const shown = resultFilter === "all" ? results : results.filter((r) => r.outcome === resultFilter);

  return (
    <div className="fixed inset-0 bg-black/40 z-40 flex items-end sm:items-center justify-center sm:p-4" onClick={onClose}>
      <div
        className="bg-white rounded-t-xl sm:rounded-lg w-full max-w-2xl max-h-[92vh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-label="Import contacts"
      >
        <div className="px-5 pt-5 pb-3 border-b border-neutral-100">
          <h3 className="font-display text-lg">Import contacts</h3>
          <p className="text-xs text-neutral-500 mt-0.5">
            Step {step} of 3 · {step === 1 ? "Choose your file" : step === 2 ? "Check the columns" : "Done"}
          </p>
        </div>

        <div className="px-5 py-4 overflow-y-auto flex-1 space-y-4">
          {error ? <p className="text-sm text-red-600">{error}</p> : null}

          {step === 1 ? (
            <>
              <div>
                <label className="label" htmlFor="import-source">
                  Moving from
                </label>
                <select id="import-source" className="input min-h-[44px]" value={presetId} onChange={(e) => { setPresetId(e.target.value); setMapping(null); }}>
                  <option value="">Detect from the file</option>
                  {IMPORT_PRESETS.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-neutral-500 mt-1.5">
                  {presetId
                    ? IMPORT_PRESETS.find((p) => p.id === presetId)?.howTo
                    : "Dubsado, HoneyBook, 17hats, Studio Ninja, Táve, Sprout Studio, Google Contacts, Outlook or any spreadsheet saved as CSV."}
                </p>
              </div>
              <label className="flex items-center justify-center gap-2 border-2 border-dashed border-neutral-300 rounded-lg min-h-[88px] px-4 text-sm text-neutral-600 cursor-pointer hover:bg-neutral-50">
                <input type="file" accept=".csv,text/csv,.txt" className="sr-only" onChange={onFile} />
                {fileName ? <span className="font-medium text-neutral-900 break-all">{fileName}</span> : <span>Tap to choose a CSV file</span>}
              </label>
              <details className="text-sm">
                <summary className="cursor-pointer text-neutral-600 min-h-[44px] flex items-center">Or paste CSV text</summary>
                <textarea
                  className="input min-h-[140px] font-mono text-xs mt-2"
                  placeholder={"Name,Email,Phone\nJane Doe,jane@example.com,+1 555 0100"}
                  value={csv}
                  onChange={(e) => {
                    setCsv(e.target.value);
                    setFileName("");
                    setMapping(null);
                  }}
                />
              </details>
              <a
                className="inline-flex items-center text-xs underline text-neutral-600 min-h-[44px]"
                href={`data:text/csv;charset=utf-8,${encodeURIComponent(TEMPLATE_CSV)}`}
                download="pixora-contacts-template.csv"
              >
                Download the Pixora template
              </a>
              {analysis ? (
                <p className="text-sm text-neutral-700">
                  Found {analysis.rows.length} row{analysis.rows.length === 1 ? "" : "s"}
                  {analysis.hasHeader ? ` · looks like ${analysis.preset.label}` : " · no header row, assuming name, email, phone"}
                  {analysis.truncated ? " · only the first 5,000 rows will be imported" : ""}
                </p>
              ) : null}
            </>
          ) : null}

          {step === 2 && analysis ? (
            <>
              <p className="text-sm text-neutral-600">
                Source: <span className="font-medium text-neutral-900">{analysis.preset.label}</span>. Pick the Pixora field for each column, or skip it.
              </p>
              <div className="space-y-2">
                {analysis.headers.map((h, i) => (
                  <div key={i} className="border border-neutral-200 rounded-md p-3 grid gap-2 sm:grid-cols-[1fr_220px] sm:items-center">
                    <div className="min-w-0">
                      <p className="text-sm font-medium truncate">{h}</p>
                      <p className="text-xs text-neutral-500 truncate">{samples(i).join(" · ") || "(empty in the first rows)"}</p>
                    </div>
                    <select
                      aria-label={`Field for ${h}`}
                      className={`input min-h-[44px] ${activeMapping[i] === "skip" ? "text-neutral-400" : ""}`}
                      value={activeMapping[i] ?? "skip"}
                      onChange={(e) => setField(i, e.target.value as ContactField)}
                    >
                      {CONTACT_FIELDS.map((f) => (
                        <option key={f.id} value={f.id}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </div>
                ))}
              </div>
              <fieldset className="space-y-1">
                <legend className="label">When a contact with the same email is already here</legend>
                <label className="flex items-center gap-3 min-h-[44px] text-sm">
                  <input type="radio" name="dedupe" checked={mode === "skip"} onChange={() => setMode("skip")} />
                  Skip that row and keep my contact as it is
                </label>
                <label className="flex items-center gap-3 min-h-[44px] text-sm">
                  <input type="radio" name="dedupe" checked={mode === "update"} onChange={() => setMode("update")} />
                  Update my contact with the file&apos;s details (tags are merged)
                </label>
              </fieldset>
              {plan ? (
                <div className="grid grid-cols-3 gap-2 text-center">
                  <div className="rounded-md bg-emerald-50 py-2">
                    <p className="text-lg font-semibold text-emerald-700">{plan.add}</p>
                    <p className="text-xs text-emerald-700">to add</p>
                  </div>
                  <div className="rounded-md bg-sky-50 py-2">
                    <p className="text-lg font-semibold text-sky-700">{plan.update}</p>
                    <p className="text-xs text-sky-700">to update</p>
                  </div>
                  <div className="rounded-md bg-neutral-100 py-2">
                    <p className="text-lg font-semibold text-neutral-700">{plan.skip}</p>
                    <p className="text-xs text-neutral-600">to skip</p>
                  </div>
                </div>
              ) : null}
              {!hasIdentity ? <p className="text-sm text-amber-700">Map at least one column to a name or email.</p> : null}
            </>
          ) : null}

          {step === 3 && summary ? (
            <>
              <p className="text-sm text-neutral-700">
                Imported from {summary.preset}: <span className="font-medium">{summary.added} added</span>, {summary.updated} updated, {summary.skipped} skipped.
                {summary.truncated ? " Only the first 5,000 rows were read; import the rest as a second file." : ""}
              </p>
              <div className="flex gap-2 flex-wrap">
                {(["all", "added", "updated", "skipped"] as const).map((f) => (
                  <button
                    key={f}
                    className={`text-xs px-3 min-h-[44px] sm:min-h-[36px] rounded-full border ${resultFilter === f ? "bg-neutral-900 text-white border-neutral-900" : "border-neutral-300 text-neutral-600"}`}
                    onClick={() => setResultFilter(f)}
                  >
                    {f === "all" ? `All (${results.length})` : `${f[0].toUpperCase()}${f.slice(1)} (${results.filter((r) => r.outcome === f).length})`}
                  </button>
                ))}
              </div>
              <div className="border border-neutral-200 rounded-md divide-y divide-neutral-100 max-h-[320px] overflow-y-auto text-sm">
                {shown.length === 0 ? <p className="p-3 text-neutral-400">Nothing here.</p> : null}
                {shown.map((r) => (
                  <div key={r.line} className="px-3 py-2">
                    <div className="flex justify-between gap-3">
                      <span className="truncate">
                        <span className="text-neutral-400 mr-1.5">Line {r.line}</span>
                        {r.name || r.email || "(blank)"}
                      </span>
                      <span
                        className={`text-[11px] px-2 py-0.5 rounded-full whitespace-nowrap ${
                          r.outcome === "added" ? "bg-emerald-100 text-emerald-700" : r.outcome === "updated" ? "bg-sky-100 text-sky-700" : "bg-neutral-100 text-neutral-600"
                        }`}
                      >
                        {r.outcome}
                      </span>
                    </div>
                    {r.reason ? <p className="text-xs text-neutral-500 mt-0.5">{r.reason}</p> : null}
                  </div>
                ))}
              </div>
            </>
          ) : null}
        </div>

        <div className="px-5 py-3 border-t border-neutral-100 flex justify-end gap-2">
          {step === 1 ? (
            <>
              <button className="btn-secondary min-h-[44px]" onClick={onClose}>
                Cancel
              </button>
              <button className="btn-primary min-h-[44px]" disabled={!analysis || !analysis.rows.length} onClick={() => setStep(2)}>
                Next
              </button>
            </>
          ) : step === 2 ? (
            <>
              <button className="btn-secondary min-h-[44px]" onClick={() => setStep(1)}>
                Back
              </button>
              <button className="btn-primary min-h-[44px]" disabled={busy || !hasIdentity || !plan || plan.add + plan.update === 0} onClick={runImport}>
                {busy ? "Importing…" : plan ? `Import ${plan.add + plan.update}` : "Import"}
              </button>
            </>
          ) : (
            <button className="btn-primary min-h-[44px]" onClick={onClose}>
              Done
            </button>
          )}
        </div>
      </div>
    </div>
  );
}
