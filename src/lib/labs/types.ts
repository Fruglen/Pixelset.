// Store build 2026-12-11: print lab integration layer.
//
// Every lab sits behind the same small interface, so an order is routed,
// submitted and tracked the same way whichever lab prints it. A provider is
// only "connected" when its server keys are set; until then orders wait in
// the queue and the dashboard says "Lab not connected yet".

export interface LabAddress {
  name: string;
  line1: string;
  line2: string;
  city: string;
  region: string;
  postal: string;
  country: string; // ISO 2 letter
  phone: string;
  email: string;
}

export interface LabJobItem {
  name: string;
  size: string;
  category: string;
  sku: string; // the lab's product reference
  options: Record<string, string | number>; // the lab's option names and values
  quantity: number;
  imageUrl: string;
  imageUrls: string[]; // every image (multi-photo products send the finished print file first)
  filename: string;
  frame: string;
  crop: "fill" | "fit";
}

export interface LabJob {
  labOrderId: string;
  orderId: string;
  reference: string; // our order number
  reprint: boolean;
  studioName: string;
  recipient: LabAddress;
  shipTo: "client" | "studio";
  speed: "economy" | "expedited" | "express";
  colorCorrection: boolean;
  packaging: string; // "" = the lab's standard box, otherwise the lab's gift packaging id
  items: LabJobItem[];
  callbackUrl: string;
}

export interface LabSubmitResult {
  ok: boolean;
  detail: string; // plain words for the timeline
  reference?: string; // the lab's id for the order
  status?: string; // our status word
  costCents?: number;
  raw?: string;
}

export interface LabStatusUpdate {
  status: string; // SENT | IN_PRODUCTION | SHIPPED | DELIVERED | REJECTED | CANCELLED
  note?: string;
  reference?: string;
  trackingNumber?: string;
  trackingUrl?: string;
  carrier?: string;
  costCents?: number;
}

export interface LabPackagingOption {
  id: string;
  label: string;
}

export interface LabProvider {
  id: string;
  name: string;
  /** Where the lab prints and ships, in plain words. */
  regions: string;
  /** ISO country codes it delivers to; empty = worldwide. */
  countries: string[];
  /** Env vars that must be set on the server. */
  keys: string[];
  /** Per-store settings it needs (shown in Store settings). */
  needsEndpoint?: boolean;
  needsEmail?: boolean;
  colorCorrection: "yes" | "per-product" | "no";
  packaging: LabPackagingOption[];
  mode(): "live" | "test" | null;
  missing(store: { labEndpoint: string; labEmail: string }): string[];
  submit(job: LabJob, store: { labEndpoint: string; labEmail: string; userId: string }): Promise<LabSubmitResult>;
  /** Ask the lab where the order is (used when a status message was missed). */
  refresh?(reference: string): Promise<LabStatusUpdate | null>;
}

export function mapSpeed<T>(speed: LabJob["speed"], table: { economy: T; expedited: T; express: T }): T {
  return table[speed] ?? table.economy;
}

/** A lab answer cut to a safe length for the order timeline. */
export function clip(text: string, n = 1500): string {
  return text.length > n ? `${text.slice(0, n)}…` : text;
}
