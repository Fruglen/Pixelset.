// Store build (labs builder), Dec 11: the shared shape every lab connector
// works with. A lab order is stored on LabOrder.payload as a LabSheet (the
// order sheet: who it ships to, which items, which options). Connectors turn
// a LabSheet into their own request. Nothing here touches the database, so the
// payload building is unit tested without a server.

export type LabId =
  | "whcc"
  | "prodigi"
  | "prodpi"
  | "millers"
  | "mpix"
  | "fujifilm"
  | "fujifilm-ca"
  | "loxley"
  | "atkins";

export interface LabInfo {
  id: LabId;
  name: string;
  region: string;
  /** "api": orders go through the lab's published API. "email": the order sheet is emailed. */
  kind: "api" | "email";
  /** The lab's own public developer documentation the connector follows. */
  docsUrl?: string;
  /** Plain words on colour correction for this lab. */
  colorCorrection: { supported: boolean; note: string };
  /** Plain words on how white label / boutique packaging is handled. */
  packaging: string;
}

export interface ShipTo {
  name: string;
  line1: string;
  line2: string;
  city: string;
  state: string;
  zip: string;
  country: string; // ISO 3166-1 alpha-2
  email: string;
  phone: string;
}

export interface LabSheetItem {
  itemId: string; // OrderItem id
  product: string;
  category: string;
  size: string;
  frame: string;
  quantity: number;
  sku: string; // Product.labSku, the lab's own product code
  colorCorrect: boolean;
  filename: string;
  /** "render" when the item has a finished print file (cards, collages), else "photo". */
  source: "render" | "photo";
}

export interface LabSheet {
  version: 2;
  lab: LabId;
  labName: string;
  orderNumber: string;
  reprint: boolean;
  atCost: boolean;
  placedAt: string;
  customer: { name: string; email: string };
  shipTo: ShipTo;
  shipToText: string;
  studioName: string;
  studioEmail: string;
  whiteLabel: boolean;
  note: string;
  items: LabSheetItem[];
}

/** A LabSheet item plus the signed link to its full-size print file, made at send time. */
export interface LabJobItem extends LabSheetItem {
  fileUrl: string;
}

export interface LabJob extends Omit<LabSheet, "items"> {
  labOrderId: string;
  items: LabJobItem[];
}

/**
 * The photographer's own lab sign-in, stored sealed (secret-vault) in
 * StoreProfile.labAccounts as { [labId]: LabAccount }.
 */
export interface LabAccount {
  apiKey?: string;
  mode?: "test" | "live";
  /** WHCC: shipping.priority, e.g. dropship_lowest_cost. Prodigi: shippingMethod. */
  shipping?: string;
  /** WHCC premium packaging id (pkg_*), used when white label packaging is on. */
  packagingId?: string;
  /** WHCC shipping.returnAddress (US only per WHCC docs), used when white label packaging is on. */
  returnAddress?: { name: string; addr1: string; addr2?: string; city: string; state: string; zip: string; phone?: string };
  /** Prodigi branding insert image (public https URL), used when white label packaging is on. */
  insertUrl?: string;
  /** Email labs: the order address the photographer typed in. */
  orderEmail?: string;
  /** Email labs: the photographer's account number at the lab, written on the order sheet. */
  accountNumber?: string;
  savedAt?: string;
  checkedAt?: string;
  checkNote?: string;
}

export type LabAccounts = Partial<Record<LabId, LabAccount>>;

export interface SubmitResult {
  sent: boolean;
  detail: string;
  labReference?: string;
  response?: string;
  /** A passing problem (network, lab busy, files still processing): try again later. */
  retryable?: boolean;
}

export interface MailLike {
  (opts: { userId?: string; to: string; subject: string; text: string; attachments?: { filename: string; content: Buffer; contentType?: string }[] }): Promise<{
    sent: boolean;
    id?: string;
    error?: string;
  }>;
}

export interface LabDeps {
  fetch: typeof fetch;
  sendMail: MailLike;
  sleep: (ms: number) => Promise<void>;
  userId?: string;
}

export interface LabAdapter {
  info: LabInfo;
  /** Is the account complete enough to send? Plain words either way. */
  ready(account: LabAccount | undefined): { ok: boolean; note: string };
  submit(job: LabJob, account: LabAccount, deps: LabDeps): Promise<SubmitResult>;
}
