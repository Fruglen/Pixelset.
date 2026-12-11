import { LABS, labIdFrom, labInfo } from "./catalog";
import { emailAdapter } from "./email";
import { prodigi } from "./prodigi";
import { whcc } from "./whcc";
import type { LabAccounts, LabAdapter, LabId } from "./types";

// Store build (labs builder), Dec 11: the adapter set used by sendLabOrder.

export function getAdapter(id: LabId): LabAdapter {
  if (id === "whcc") return whcc;
  if (id === "prodigi") return prodigi;
  return emailAdapter(id);
}

export interface LabStatusRow {
  id: LabId;
  name: string;
  region: string;
  kind: "api" | "email";
  docsUrl: string;
  ready: boolean;
  status: string;
  colorCorrection: { supported: boolean; note: string };
  packaging: string;
}

export function labStatusRows(accounts: LabAccounts): LabStatusRow[] {
  return LABS.map((l) => {
    const r = getAdapter(l.id).ready(accounts[l.id]);
    return {
      id: l.id,
      name: l.name,
      region: l.region,
      kind: l.kind,
      docsUrl: l.docsUrl ?? "",
      ready: r.ok,
      status: r.ok ? r.note : l.kind === "api" ? "Needs your lab account" : r.note,
      colorCorrection: l.colorCorrection,
      packaging: l.packaging,
    };
  });
}

export { LABS, labIdFrom, labInfo };
export type { LabId };
