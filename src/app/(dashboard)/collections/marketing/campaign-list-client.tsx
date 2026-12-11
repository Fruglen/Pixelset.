"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import { formatDate } from "@/lib/utils";
import { MarketingEmpty, SearchBox, TabRow } from "./marketing-ui";

type Campaign = { id: string; name: string; subject: string; status: string; scheduledFor: string | null; sentAt: string | null; updatedAt: string; recipients: number; openRate?: number };
type Tab = "all" | "draft" | "scheduled" | "sent";

const CREATE_HREF = "/studio/campaigns?new=1";

export default function CampaignListClient({ campaigns }: { campaigns: Campaign[] }) {
  const [q, setQ] = useState("");
  const [tab, setTab] = useState<Tab>("all");
  const rows = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return campaigns.filter((c) => {
      if (tab === "draft" && c.status !== "DRAFT") return false;
      if (tab === "sent" && c.status !== "SENT") return false;
      if (tab === "scheduled" && !(c.status === "SCHEDULED" && c.scheduledFor && new Date(c.scheduledFor).getTime() > Date.now())) return false;
      return !needle || c.name.toLowerCase().includes(needle) || c.subject.toLowerCase().includes(needle);
    });
  }, [campaigns, q, tab]);

  return (
    <div>
      <div className="flex flex-wrap items-center justify-between gap-y-3 mb-5">
        <h1 className="text-2xl font-semibold text-neutral-900">Email Campaigns</h1>
        <Link href={CREATE_HREF} className="btn-primary">
          + Create Campaign
        </Link>
      </div>
      <>
          <div className="mb-4">
            <SearchBox value={q} onChange={setQ} placeholder="Search campaigns" />
          </div>
          <TabRow<Tab>
            tabs={[
              { id: "all", label: "All" },
              { id: "draft", label: "Draft" },
              { id: "scheduled", label: "Scheduled" },
              { id: "sent", label: "Sent" },
            ]}
            active={tab}
            onChange={setTab}
          />
          {campaigns.length === 0 ? (
            <MarketingEmpty
              title="No email campaigns yet"
              body="Create your first email campaign to promote your work and drive sales."
              cta="Create Campaign"
              href={CREATE_HREF}
            />
          ) : rows.length === 0 ? (
            <p className="py-12 text-center text-sm text-neutral-500">No campaigns here.</p>
          ) : (
            <div className="border border-neutral-200 rounded-lg divide-y divide-neutral-100 bg-white">
              {rows.map((c) => (
                <Link key={c.id} href={`/studio/campaigns?edit=${c.id}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 hover:bg-neutral-50">
                  <div className="min-w-0">
                    <p className="text-sm font-medium text-neutral-900 truncate">{c.name}</p>
                    <p className="text-xs text-neutral-500 truncate">{c.subject}</p>
                  </div>
                  <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-neutral-500">
                    {c.status === "SENT" ? <span>{c.recipients} recipients · {c.openRate ?? 0}% opened</span> : null}
                    <span>{c.status === "SENT" && c.sentAt ? `Sent ${formatDate(new Date(c.sentAt))}` : c.status === "SCHEDULED" && c.scheduledFor ? `Scheduled ${formatDate(new Date(c.scheduledFor))}` : `Edited ${formatDate(new Date(c.updatedAt))}`}</span>
                    <span
                      className={`px-2 py-0.5 rounded-full ${c.status === "SENT" ? "bg-emerald-50 text-emerald-700" : "bg-neutral-100 text-neutral-600"}`}
                    >
                      {c.status === "SENT" ? "Sent" : c.status === "SCHEDULED" ? "Scheduled" : "Draft"}
                    </span>
                  </div>
                </Link>
              ))}
            </div>
          )}
      </>
    </div>
  );
}
