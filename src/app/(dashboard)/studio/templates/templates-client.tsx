"use client";

import { useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import type { CustomVariable } from "@/lib/contract-vars";
import { EmailTemplatesManager, type SavedEmailTemplate } from "./email-templates-manager";

export type TemplateTab = "contracts" | "invoices" | "questionnaires" | "quotes" | "emails";

interface Item {
  id: string;
  name: string;
  href: string;
  date: string;
  detail: string;
}

const TABS: { id: TemplateTab; label: string }[] = [
  { id: "contracts", label: "Contracts" },
  { id: "invoices", label: "Invoices" },
  { id: "questionnaires", label: "Questionnaires" },
  { id: "quotes", label: "Quotes" },
  { id: "emails", label: "Emails" },
];

// "+ New Template" goes to the existing create flow for each kind.
const NEW_HREF: Record<TemplateTab, string> = {
  contracts: "/studio/contracts?newTemplate=1",
  invoices: "/studio/invoices?new=1",
  questionnaires: "/studio/questionnaires?new=1",
  quotes: "/studio/invoices?new=1&kind=quote",
  emails: "/settings/emails",
};

const EMPTY: Record<TemplateTab, { title: string; body: string }> = {
  contracts: { title: "No contract templates yet", body: "Create a template to reuse your contract settings." },
  invoices: { title: "No invoice templates yet", body: "Create a template to reuse your invoice settings." },
  questionnaires: { title: "No questionnaire templates yet", body: "Create a template to reuse your questionnaire settings." },
  quotes: { title: "No quote templates yet", body: "Create a template to reuse your quote settings." },
  emails: { title: "No email templates yet", body: "Create a template to reuse your email settings." },
};

function initials(name: string) {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0]!.toUpperCase())
      .join("") || "T"
  );
}

export function TemplatesClient({
  initialTab,
  contracts,
  questionnaires,
  emails,
  savedEmails = [],
  smartFields = [],
  customVariables = [],
  business = {},
}: {
  initialTab: TemplateTab;
  contracts: Item[];
  questionnaires: Item[];
  emails: Item[];
  savedEmails?: SavedEmailTemplate[];
  smartFields?: { token: string; label: string }[];
  customVariables?: CustomVariable[];
  business?: Record<string, string>;
}) {
  const router = useRouter();
  const pathname = usePathname();
  const [tab, setTab] = useState<TemplateTab>(initialTab);
  const [query, setQuery] = useState("");

  const data: Record<TemplateTab, Item[]> = { contracts, invoices: [], questionnaires, quotes: [], emails };
  const all = data[tab];
  const q = query.trim().toLowerCase();
  const items = q ? all.filter((i) => `${i.name} ${i.detail}`.toLowerCase().includes(q)) : all;

  function selectTab(t: TemplateTab) {
    setTab(t);
    router.replace(t === "contracts" ? pathname : `${pathname}?tab=${t}`, { scroll: false });
  }

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between gap-3 flex-wrap">
        <h1 className="font-display text-2xl">Templates</h1>
        <div className="flex items-center gap-2">
          <input className="input !py-1.5 w-56" placeholder="Search" value={query} onChange={(e) => setQuery(e.target.value)} aria-label="Search templates" />
          {tab === "emails" ? null : (
            <Link href={NEW_HREF[tab]} className="btn-primary">
              + New Template
            </Link>
          )}
        </div>
      </div>

      <div className="border-b border-neutral-200 flex gap-6 overflow-x-auto">
        {TABS.map((t) => (
          <button key={t.id} onClick={() => selectTab(t.id)} className={`pb-2.5 text-sm whitespace-nowrap ${tab === t.id ? "tab-active" : "tab-inactive"}`}>
            {t.label}
          </button>
        ))}
      </div>

      {tab === "emails" ? (
        <EmailTemplatesManager
          templates={savedEmails}
          smartFields={smartFields}
          customVariables={customVariables}
          business={business}
          query={query}
          automated={emails.map((e) => ({ id: e.id, name: e.name, detail: e.detail }))}
        />
      ) : all.length === 0 ? (
        <div className="card p-10 text-center">
          <p className="font-medium">{EMPTY[tab].title}</p>
          <p className="text-sm text-neutral-500 mt-1">{EMPTY[tab].body}</p>
        </div>
      ) : items.length === 0 ? (
        <p className="text-sm text-neutral-500">No templates match your search.</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs uppercase tracking-wide text-neutral-400 border-b border-neutral-200">
                <th className="text-left px-4 py-2 font-medium">Name</th>
                <th className="text-left px-4 py-2 font-medium">Date Created</th>
                <th className="px-4 py-2" />
              </tr>
            </thead>
            <tbody>
              {items.map((i) => (
                <tr key={i.id} className="border-b border-neutral-100 hover:bg-neutral-50">
                  <td className="px-4 py-3">
                    <Link href={i.href} className="flex items-center gap-3">
                      <span className="h-8 w-8 rounded-full bg-neutral-100 text-neutral-600 text-xs font-medium flex items-center justify-center shrink-0">
                        {initials(i.name)}
                      </span>
                      <span className="min-w-0">
                        <span className="block font-medium truncate">{i.name}</span>
                        {i.detail ? <span className="block text-xs text-neutral-500 truncate">{i.detail}</span> : null}
                      </span>
                    </Link>
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-neutral-600">
                    {new Date(i.date).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}
                  </td>
                  <td className="px-4 py-3 text-right">
                    <Link href={i.href} className="text-xs underline text-neutral-600">
                      Edit
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
