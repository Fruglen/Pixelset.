// Everything the studio phone app says to the Pixora server, in one file so it
// is easy to adapt when the server changes.
//
// Reads (lists) come from /api/v1/studio/*, which another builder is making
// (contract: /mnt/project-files/pixora/build/galleries-web-coordination.md,
// "phone apps (native) — what they will call"). Until a read is deployed it
// answers 404 with no JSON body, and we report { ready: false } so a screen can
// say so honestly instead of showing made-up rows.
//
// Writes use the dashboard routes that already exist and accept the signed-in
// session cookie. Each function names the route file it matches.
//
// No React Native imports: this file runs in unit tests under Node.

import { ApiError, type Client } from "./http";

// ---------------------------------------------------------------- shapes

export type Page<T> = { items: T[]; nextCursor?: string | null };
/** A list read: ready with rows, or not deployed on the server yet. */
export type Listed<T> = ({ ready: true } & Page<T>) | { ready: false };
/** A single-item read: ready with the item, or not deployed yet. */
export type Got<T> = { ready: true; item: T } | { ready: false };

export type Booking = {
  id: string;
  title: string;
  clientName: string;
  clientEmail: string;
  sessionTypeName: string;
  startsAt: string;
  endsAt: string;
  location: string;
  /** PENDING | AWAITING_CLIENT | CONFIRMED | CANCELLED | WAITLIST | COMPLETED */
  status: string;
  /** UNPAID | RETAINER_PAID | PAID */
  paymentStatus: string;
  totalCents: number;
  paidCents: number;
  // Optional extras the read may add; the app works without them.
  approvalState?: string | null;
  contactId?: string | null;
  notes?: string | null;
  needsApproval?: boolean;
  meetingLink?: string | null;
  callPhone?: string | null;
  clientPhone?: string | null;
};

/** One booking with what's tied to it (GET /api/v1/studio/bookings/{id}). */
export type BookingDetail = Booking & {
  addOns: { name: string; priceCents: number }[];
  retainerCents: number;
  discountCents: number;
  contract: { id: string; title: string; status: string; signedAt: string | null; url: string } | null;
  project: { id: string; name: string; stage: string } | null;
  invoices: Invoice[];
  webUrl: string;
};

export type Inquiry = {
  id: string;
  kind: string;
  name: string;
  email: string;
  message: string;
  createdAt: string;
  bookingId?: string | null;
  /** For booking requests: when the session is. */
  startsAt?: string | null;
  unread?: boolean;
};

export type Invoice = {
  id: string;
  number: string;
  clientName: string;
  totalCents: number;
  dueCents: number;
  /** DRAFT | SENT | PAID | CANCELLED (OVERDUE may be reported too) */
  status: string;
  dueDate: string | null;
  token: string;
  title?: string | null;
  contactId?: string | null;
  bookingId?: string | null;
  /** The client's payment page (empty for drafts). */
  payUrl?: string;
  issueDate?: string | null;
  clientEmail?: string | null;
};

export type OfflineMethod = "cash" | "check" | "bank_transfer" | "other";
export type InvoicePayment = { id: string; label: string; dueDate: string; amountCents: number; paidAt: string | null; method: string };
export type InvoiceDetail = Invoice & {
  items: LineItem[];
  subtotalCents: number;
  discountCents: number;
  taxCents: number;
  tipCents: number;
  payments: InvoicePayment[];
  notes: string;
  booking: { id: string; title: string; startsAt: string } | null;
  webUrl: string;
  canRecordPayment: boolean;
  paymentMethods: { id: OfflineMethod; label: string }[];
};

export type DocKind = "contract" | "questionnaire" | "quote";
export type StudioDocument = {
  id: string;
  kind: DocKind;
  title: string;
  clientName: string;
  status: string;
  updatedAt: string;
  contactId?: string | null;
  clientEmail?: string | null;
  /** Contract wording, when the read includes it. */
  body?: string | null;
  /** What the client opens (empty while a draft). */
  clientUrl?: string;
};

export type Thread = {
  id: string;
  contactName: string;
  subject: string;
  preview: string;
  unread: boolean;
  updatedAt: string;
  contactEmail?: string | null;
  /** Message kind: BOOKING, EMAIL, PAYMENT, CONTRACT, LEAD... */
  kind?: string;
  body?: string;
};
export type ThreadMessage = { id: string; from: string; body: string; sentAt: string; direction: "in" | "out" | string };

export type Project = {
  id: string;
  name: string;
  stage: string;
  clientName: string;
  eventDate: string | null;
  /** The server keeps one notes text per project; the read may split it into entries. */
  notes?: string[] | string | null;
  contactId?: string | null;
  bookingId?: string | null;
  bookingTitle?: string | null;
  typeName?: string | null;
  archived?: boolean;
};

export type ContactNote = { id: string; body: string; createdAt: string };
export type Contact = {
  id: string;
  name: string;
  email: string;
  phone: string;
  company?: string | null;
  state?: string | null;
  notes?: ContactNote[] | null;
  address?: string | null;
  tags?: string[];
  bookingCount?: number;
  invoiceCount?: number;
  bookings?: Booking[];
  invoices?: Invoice[];
  projects?: { id: string; name: string; stage: string; archived: boolean }[];
  documents?: { id: string; kind: DocKind; title: string; status: string; url: string }[];
  webUrl?: string;
};

export type Notification = { id: string; kind: string; title: string; body: string; href: string; read: boolean; createdAt: string };
export type Stage = { key: string; label: string; color: string; order: number };
export type Totals = { subtotal: number; discount: number; tax: number; tip: number; total: number };

export type SignInResult = { step: "done" } | { step: "code" };
export type CodeResult = { step: "done"; usedRecovery: boolean; recoveryLeft: number | null } | { step: "restart"; message: string };

export type NewBooking = {
  mode?: "CONFIRMED" | "AWAITING_CLIENT";
  contactId?: string;
  clientName?: string;
  clientEmail?: string;
  clientPhone?: string;
  title: string;
  /** YYYY-MM-DD */
  date: string;
  /** HH:MM, 24-hour */
  time: string;
  durationMin: number;
  priceCents: number;
  notes?: string;
  sendConfirmation?: boolean;
};

export type LineItem = { description: string; qty: number; unitCents: number };

export type PushRegisterBody = { platform: "IOS" | "ANDROID"; token: string; label: string; appId: string; sandbox: boolean };
export type PushDevice = { id: string; platform: string; label: string; createdAt: string; lastSentAt: string | null };

export type TerminalAddress = { displayName?: string; line1: string; city: string; state: string; postalCode: string; country?: string };
export type TerminalStatus = { connected: true; location: string | null } | { connected: false; message: string };
export type PaymentIntentAnswer = { paymentIntent: string; clientSecret: string; amountCents: number; tipCents: number };

// ---------------------------------------------------------------- server shapes (docs/api-v1.md section 3)

type ServerContactLite = { id: string; name: string; email: string; phone?: string } | null;
export type ServerBooking = {
  id: string;
  title: string;
  startsAt: string;
  endsAt: string;
  status: string;
  needsApproval: boolean;
  paymentStatus: string;
  totalCents: number;
  paidCents: number;
  meetingLink: string;
  callPhone: string;
  where: string;
  sessionType: { id: string; name: string } | null;
  contact: ServerContactLite;
  notes: string;
};
type ServerBookingDetail = ServerBooking & {
  addOns?: { name: string; priceCents: number }[];
  retainerCents?: number;
  discountCents?: number;
  contract?: BookingDetail["contract"];
  project?: BookingDetail["project"];
  invoices?: ServerInvoice[];
  webUrl?: string;
};
export type ServerInvoice = {
  id: string;
  number: string;
  title: string;
  status: string;
  issueDate: string;
  dueDate: string | null;
  totalCents: number;
  balanceCents: number;
  contact: ServerContactLite;
  payUrl: string;
};
type ServerInvoiceDetail = ServerInvoice & {
  subtotalCents?: number;
  discountCents?: number;
  taxCents?: number;
  tipCents?: number;
  items?: { description?: string; qty?: number; quantity?: number; unitCents?: number; priceCents?: number }[];
  payments?: InvoicePayment[];
  notes?: string;
  booking?: { id: string; title: string; startsAt: string } | null;
  webUrl?: string;
  canRecordPayment?: boolean;
  paymentMethods?: { id: string; label: string }[];
};
type ServerDocument = { id: string; type: string; title: string; status: string; contact: ServerContactLite; updatedAt: string; clientUrl: string };
export type ServerMessage = { id: string; kind: string; name: string; email: string; subject: string; body: string; meta?: string; read: boolean; createdAt: string };
type ServerProject = {
  id: string;
  name: string;
  stage: string;
  order?: number;
  type: { id: string; name: string } | null;
  contact: ServerContactLite;
  booking: { id: string; title: string; startsAt: string } | null;
  archived?: boolean;
  updatedAt?: string;
};
type ServerContact = {
  id: string;
  name: string;
  email: string;
  phone: string;
  company?: string;
  state?: string;
  address?: string;
  tags?: string[];
  bookings?: number | ServerBooking[];
  invoices?: number | ServerInvoice[];
  notes?: ContactNote[];
  projects?: { id: string; name: string; stage: string; archived: boolean }[];
  contracts?: { id: string; title: string; status: string; url: string }[];
  quotes?: { id: string; title: string; status: string; url: string }[];
  questionnaires?: { id: string; status: string; url: string }[];
  webUrl?: string;
};
type SignInAnswer = { token: string; expiresAt?: string; role?: string; roleLabel?: string };
export type TodayAnswer = {
  date: string;
  timeZone: string;
  role: string;
  roleLabel: string;
  bookings: ServerBooking[];
  blockedTime: { id: string; label: string; startsAt: string; endsAt: string }[];
  counts: { bookingsNext7Days: number; unreadMessages: number; bookingsWaitingForApproval: number };
  outstandingCents: number | null;
};

// ---------------------------------------------------------------- mapping server rows to app rows

export function bookingIn(b: ServerBooking): Booking {
  return {
    id: b.id,
    title: b.title,
    clientName: b.contact?.name ?? "",
    clientEmail: b.contact?.email ?? "",
    clientPhone: b.contact?.phone ?? "",
    sessionTypeName: b.sessionType?.name ?? "",
    startsAt: b.startsAt,
    endsAt: b.endsAt,
    location: b.where || "",
    status: b.status,
    paymentStatus: b.paymentStatus,
    totalCents: b.totalCents || 0,
    paidCents: b.paidCents || 0,
    approvalState: b.needsApproval ? "REQUESTED" : null,
    needsApproval: !!b.needsApproval,
    contactId: b.contact?.id ?? null,
    notes: b.notes ?? "",
    meetingLink: b.meetingLink || null,
    callPhone: b.callPhone || null,
  };
}

function bookingDetailIn(b: ServerBookingDetail): BookingDetail {
  return {
    ...bookingIn(b),
    addOns: Array.isArray(b.addOns) ? b.addOns : [],
    retainerCents: b.retainerCents ?? 0,
    discountCents: b.discountCents ?? 0,
    contract: b.contract ?? null,
    project: b.project ?? null,
    invoices: Array.isArray(b.invoices) ? b.invoices.map(invoiceIn) : [],
    webUrl: b.webUrl ?? "",
  };
}

/** The token at the end of the client's pay page address (/pay/{token}). */
export function payToken(payUrl: string | null | undefined): string {
  const m = (payUrl ?? "").match(/\/pay\/([^/?#]+)/);
  return m ? decodeURIComponent(m[1]) : "";
}

export function invoiceIn(i: ServerInvoice): Invoice {
  return {
    id: i.id,
    number: i.number,
    title: i.title || null,
    clientName: i.contact?.name ?? "",
    clientEmail: i.contact?.email ?? "",
    contactId: i.contact?.id ?? null,
    totalCents: i.totalCents || 0,
    dueCents: i.balanceCents || 0,
    status: i.status,
    dueDate: i.dueDate,
    issueDate: i.issueDate ?? null,
    token: payToken(i.payUrl),
    payUrl: i.payUrl || "",
  };
}

const METHODS: OfflineMethod[] = ["cash", "check", "bank_transfer", "other"];

function invoiceDetailIn(i: ServerInvoiceDetail): InvoiceDetail {
  const items = (i.items ?? []).map((it) => ({ description: String(it.description ?? ""), qty: Number(it.qty ?? it.quantity ?? 1) || 1, unitCents: Number(it.unitCents ?? it.priceCents ?? 0) || 0 }));
  return {
    ...invoiceIn(i),
    bookingId: i.booking?.id ?? null,
    items,
    subtotalCents: i.subtotalCents ?? i.totalCents ?? 0,
    discountCents: i.discountCents ?? 0,
    taxCents: i.taxCents ?? 0,
    tipCents: i.tipCents ?? 0,
    payments: Array.isArray(i.payments) ? i.payments : [],
    notes: i.notes ?? "",
    booking: i.booking ?? null,
    webUrl: i.webUrl ?? "",
    canRecordPayment: i.canRecordPayment !== false,
    paymentMethods: (i.paymentMethods ?? []).filter((m): m is { id: OfflineMethod; label: string } => METHODS.includes(m.id as OfflineMethod)),
  };
}

export function documentIn(d: ServerDocument): StudioDocument {
  return {
    id: d.id,
    kind: (["contract", "quote", "questionnaire"].includes(d.type) ? d.type : "contract") as DocKind,
    title: d.title,
    clientName: d.contact?.name ?? "",
    clientEmail: d.contact?.email ?? null,
    contactId: d.contact?.id ?? null,
    status: d.status,
    updatedAt: d.updatedAt,
    clientUrl: d.clientUrl || "",
  };
}

export function threadIn(m: ServerMessage): Thread {
  return {
    id: m.id,
    contactName: m.name || m.email || "",
    contactEmail: m.email || null,
    subject: m.subject || "",
    preview: (m.body || "").replace(/\s+/g, " ").trim().slice(0, 140),
    body: m.body || "",
    unread: !m.read,
    updatedAt: m.createdAt,
    kind: m.kind,
  };
}

export function projectIn(p: ServerProject): Project {
  return {
    id: p.id,
    name: p.name,
    stage: p.stage,
    clientName: p.contact?.name ?? "",
    contactId: p.contact?.id ?? null,
    eventDate: p.booking?.startsAt ?? null,
    bookingId: p.booking?.id ?? null,
    bookingTitle: p.booking?.title ?? null,
    typeName: p.type?.name ?? null,
    archived: !!p.archived,
    // Notes are not part of this read; undefined means "unknown", so the app never overwrites them.
    notes: undefined,
  };
}

export function contactIn(c: ServerContact): Contact {
  const lite = { id: c.id, name: c.name, email: c.email, phone: c.phone };
  const docs = [
    ...(c.contracts ?? []).map((k) => ({ id: k.id, kind: "contract" as const, title: k.title, status: k.status, url: k.url })),
    ...(c.quotes ?? []).map((q) => ({ id: q.id, kind: "quote" as const, title: q.title, status: q.status, url: q.url })),
    ...(c.questionnaires ?? []).map((q) => ({ id: q.id, kind: "questionnaire" as const, title: "Questionnaire", status: q.status, url: q.url })),
  ];
  return {
    id: c.id,
    name: c.name,
    email: c.email,
    phone: c.phone ?? "",
    company: c.company ?? null,
    state: c.state ?? null,
    address: c.address ?? null,
    tags: Array.isArray(c.tags) ? c.tags : [],
    bookingCount: typeof c.bookings === "number" ? c.bookings : Array.isArray(c.bookings) ? c.bookings.length : undefined,
    invoiceCount: typeof c.invoices === "number" ? c.invoices : Array.isArray(c.invoices) ? c.invoices.length : undefined,
    bookings: Array.isArray(c.bookings) ? c.bookings.map((b) => bookingIn({ ...b, contact: b.contact ?? lite })) : undefined,
    invoices: Array.isArray(c.invoices) ? c.invoices.map((i) => invoiceIn({ ...i, contact: i.contact ?? lite })) : undefined,
    projects: c.projects,
    documents: c.contracts || c.quotes || c.questionnaires ? docs : undefined,
    notes: Array.isArray(c.notes) ? c.notes : undefined,
    webUrl: c.webUrl,
  };
}

// ---------------------------------------------------------------- days

function pad2(n: number) {
  return String(n).padStart(2, "0");
}
/** The phone's own calendar day, YYYY-MM-DD. */
export function ymdLocal(d: Date): string {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
/**
 * The calendar read takes whole days (inclusive). Screens pass instants where
 * `to` is the start of the day after, so that day is not included.
 */
export function toDayRange(from: string, to: string): { from: string; to: string } {
  const isDay = (v: string) => /^\d{4}-\d{2}-\d{2}$/.test(v);
  const f = isDay(from) ? from : ymdLocal(new Date(from));
  if (isDay(to)) return { from: f, to };
  const t = new Date(to);
  const midnight = t.getHours() === 0 && t.getMinutes() === 0 && t.getSeconds() === 0 && t.getMilliseconds() === 0;
  const end = midnight && t.getTime() > new Date(from).getTime() ? new Date(t.getTime() - 1) : t;
  const e = ymdLocal(end);
  return { from: f, to: e < f ? f : e };
}

// ---------------------------------------------------------------- helpers

/** A route that isn't deployed answers 404 without our JSON error body. */
export function isNotDeployed(e: unknown): boolean {
  return e instanceof ApiError && e.status === 404 && typeof e.data.error !== "string";
}

export const NOT_YET_MESSAGE = "This list arrives with the next Pixora server update.";

function pageOf<T>(raw: unknown, key = "items"): { items: T[]; nextCursor: string | null } {
  const r = (raw ?? {}) as Record<string, unknown>;
  const rows = Array.isArray(r[key]) ? r[key] : Array.isArray(r.items) ? r.items : [];
  return { items: rows as T[], nextCursor: typeof r.nextCursor === "string" ? r.nextCursor : null };
}

export type StudioApiOptions = {
  /** Called when the server says the session is gone (any 401 outside sign-in). */
  onSignedOut?: () => void;
  /** The saved pxa_ token, if any. */
  getToken?: () => Promise<string | null> | string | null;
  /** Save (or with null, forget) the token. */
  setToken?: (token: string | null) => Promise<void> | void;
  /** Shown in Settings, Security on the web as "Pixora app on <deviceName>". */
  deviceName?: string;
};

export function createStudioApi(client: Client, opts: StudioApiOptions = {}) {
  const signedOut = (e: unknown) => {
    if (e instanceof ApiError && e.status === 401) opts.onSignedOut?.();
  };
  let pending: { email: string; password: string } | null = null;
  async function authHeaders(): Promise<Record<string, string>> {
    const t = await opts.getToken?.();
    return t ? { Authorization: `Bearer ${t}` } : {};
  }
  async function finishSignIn(r: SignInAnswer) {
    if (!r || typeof r.token !== "string" || !r.token) throw new ApiError("Pixora didn't send a sign-in. Please try again.", 502);
    await opts.setToken?.(r.token);
  }
  async function get<T>(path: string, query?: Record<string, string | number | boolean | undefined | null>): Promise<T> {
    try {
      return await client.get<T>(path, query, await authHeaders());
    } catch (e) {
      signedOut(e);
      throw e;
    }
  }
  async function send<T>(method: "POST" | "PATCH" | "PUT" | "DELETE", path: string, body?: unknown): Promise<T> {
    try {
      return await client.send<T>(method, path, body, await authHeaders());
    } catch (e) {
      signedOut(e);
      throw e;
    }
  }
  async function listRaw(path: string, query?: Record<string, string | number | boolean | undefined | null>): Promise<Record<string, unknown> | null> {
    try {
      return (await get<Record<string, unknown>>(path, query)) ?? {};
    } catch (e) {
      if (isNotDeployed(e)) return null;
      throw e;
    }
  }
  async function list<T>(path: string, key: string, query?: Record<string, string | number | boolean | undefined | null>): Promise<({ ready: true } & { items: T[]; nextCursor: string | null }) | { ready: false }> {
    const raw = await listRaw(path, query);
    return raw ? { ready: true, ...pageOf<T>(raw, key) } : { ready: false };
  }
  async function one<T>(path: string, key: string): Promise<Got<T>> {
    try {
      const raw = (await get<Record<string, unknown>>(path)) ?? {};
      const item = (raw[key] && typeof raw[key] === "object" ? raw[key] : raw) as T;
      return { ready: true, item };
    } catch (e) {
      if (isNotDeployed(e)) return { ready: false };
      throw e;
    }
  }
  const id = (s: string) => encodeURIComponent(s);

  return {
    // ------------------------------------------------------------ sign-in (D06)
    // src/app/api/v1/auth/sign-in/route.ts and sign-out/route.ts. The server
    // answers with a pxa_ session token that the app keeps in secure storage
    // and sends as "Authorization: Bearer pxa_..." on every call.

    /** Step one. Wrong email or password throws ApiError 401 (no sign-out callback). */
    async signIn(email: string, password: string): Promise<SignInResult> {
      pending = null;
      try {
        await finishSignIn(await client.send<SignInAnswer>("POST", "/api/v1/auth/sign-in", { email: email.trim(), password, deviceName: opts.deviceName ?? "" }));
        return { step: "done" };
      } catch (e) {
        if (e instanceof ApiError && e.status === 401 && e.data.twoFactor === true) {
          pending = { email: email.trim(), password };
          return { step: "code" };
        }
        throw e;
      }
    },
    /** Step two: the code from the authenticator app, or a recovery code. */
    async submitCode(code: string): Promise<CodeResult> {
      if (!pending) return { step: "restart", message: "Please enter your email and password again." };
      try {
        await finishSignIn(await client.send<SignInAnswer>("POST", "/api/v1/auth/sign-in", { ...pending, code: code.trim(), deviceName: opts.deviceName ?? "" }));
        pending = null;
        return { step: "done", usedRecovery: false, recoveryLeft: null };
      } catch (e) {
        if (e instanceof ApiError && e.status === 429) pending = null;
        throw e;
      }
    },
    async signOut(): Promise<void> {
      const h = await authHeaders();
      if (h.Authorization) await client.send("POST", "/api/v1/auth/sign-out", undefined, h).catch(() => undefined);
      await opts.setToken?.(null);
    },
    /** Signed in when a saved token still works. False on 401; network problems throw. */
    async isSignedIn(): Promise<boolean> {
      const h = await authHeaders();
      if (!h.Authorization) return false;
      try {
        await client.get("/api/v1/studio/today", undefined, h);
        return true;
      } catch (e) {
        if (e instanceof ApiError && e.status === 401) {
          await opts.setToken?.(null);
          return false;
        }
        throw e;
      }
    },
    /** src/app/api/account/profile/route.ts GET */
    profile: () => get<{ businessName: string | null; website: string | null }>("/api/account/profile"),

    // ------------------------------------------------------------ reads (D06-D11, /api/v1/studio/*, see docs/api-v1.md)
    /** GET /api/v1/studio/today */
    today: () => get<TodayAnswer>("/api/v1/studio/today"),
    /** GET /api/v1/studio/calendar (up to 62 days; from/to may be ISO instants or YYYY-MM-DD). */
    async bookings(q: { from: string; to: string }): Promise<Listed<Booking>> {
      const r = await list<ServerBooking>("/api/v1/studio/calendar", "bookings", toDayRange(q.from, q.to));
      return r.ready ? { ready: true, items: r.items.map(bookingIn), nextCursor: null } : r;
    },
    /** GET /api/v1/studio/bookings/{id} */
    async booking(bookingId: string): Promise<Got<BookingDetail>> {
      const r = await one<ServerBookingDetail>(`/api/v1/studio/bookings/${id(bookingId)}`, "booking");
      return r.ready ? { ready: true, item: bookingDetailIn(r.item) } : r;
    },
    /**
     * Requests: bookings waiting for approval in the next 62 days, plus contact
     * form leads from the inbox. There is no separate inquiries list on the server.
     */
    async inquiries(): Promise<Listed<Inquiry>> {
      const now = new Date();
      const end = new Date(now.getTime() + 61 * 86_400_000);
      const [cal, leads] = await Promise.all([
        list<ServerBooking>("/api/v1/studio/calendar", "bookings", { from: ymdLocal(now), to: ymdLocal(end) }),
        list<ServerMessage>("/api/v1/studio/inbox", "messages", { kind: "LEAD", limit: 50 }),
      ]);
      if (!cal.ready && !leads.ready) return { ready: false };
      const requests: Inquiry[] = cal.ready
        ? cal.items.filter((b) => b.needsApproval).map((b) => ({
            id: `booking:${b.id}`,
            kind: "BOOKING",
            name: b.contact?.name ?? "",
            email: b.contact?.email ?? "",
            message: [b.title, b.sessionType?.name, b.notes].filter(Boolean).join(" · "),
            createdAt: b.startsAt,
            startsAt: b.startsAt,
            bookingId: b.id,
          }))
        : [];
      const fromForms: Inquiry[] = leads.ready
        ? leads.items.map((m) => ({ id: m.id, kind: m.kind, name: m.name, email: m.email, message: [m.subject, m.body].filter(Boolean).join("\n\n"), createdAt: m.createdAt, bookingId: null, unread: !m.read }))
        : [];
      return { ready: true, items: [...requests, ...fromForms], nextCursor: null };
    },
    /** GET /api/v1/studio/invoices: "unpaid" asks for sent ones still owed plus drafts. */
    async invoices(q: { status?: "unpaid" | "paid" | ""; cursor?: string; contactId?: string } = {}): Promise<Listed<Invoice>> {
      const status = q.status === "paid" ? "PAID" : "ALL";
      const r = await list<ServerInvoice>("/api/v1/studio/invoices", "invoices", { status, cursor: q.cursor, contactId: q.contactId, limit: 100 });
      if (!r.ready) return r;
      let items = r.items.map(invoiceIn);
      if (q.status === "unpaid") items = items.filter((i) => ["DRAFT", "SENT", "PARTIAL", "OVERDUE"].includes(i.status));
      return { ready: true, items, nextCursor: r.nextCursor };
    },
    /** GET /api/v1/studio/invoices/{id} */
    async invoice(invoiceId: string): Promise<Got<InvoiceDetail>> {
      const r = await one<ServerInvoiceDetail>(`/api/v1/studio/invoices/${id(invoiceId)}`, "invoice");
      return r.ready ? { ready: true, item: invoiceDetailIn(r.item) } : r;
    },
    /** POST /api/v1/studio/invoices/{id}/payments: money paid outside Pixora (cash, check, bank transfer). */
    async recordPayment(invoiceId: string, method: OfflineMethod, installmentId?: string): Promise<InvoiceDetail> {
      const r = await send<{ ok: true; invoice: ServerInvoiceDetail }>("POST", `/api/v1/studio/invoices/${id(invoiceId)}/payments`, { method, ...(installmentId ? { installmentId } : {}) });
      return invoiceDetailIn(r.invoice);
    },
    /** GET /api/v1/studio/documents?type= */
    async documents(kind: DocKind, contactId?: string): Promise<Listed<StudioDocument>> {
      const r = await list<ServerDocument>("/api/v1/studio/documents", "documents", { type: kind, contactId, limit: 200 });
      return r.ready ? { ready: true, items: r.items.map(documentIn), nextCursor: null } : r;
    },
    /** GET /api/v1/studio/inbox. Each message is its own conversation row. */
    async inbox(q: { cursor?: string; filter?: "all" | "unread"; q?: string } = {}): Promise<Listed<Thread> & { unread?: number }> {
      const raw = await listRaw("/api/v1/studio/inbox", { cursor: q.cursor, filter: q.filter ?? "all", q: q.q, limit: 30 });
      if (!raw) return { ready: false };
      const page = pageOf<ServerMessage>(raw, "messages");
      return { ready: true, items: page.items.map(threadIn), nextCursor: page.nextCursor, unread: typeof raw.unread === "number" ? raw.unread : undefined };
    },
    /** The server has no single-message read; the app opens a message from the inbox row it already has. */
    async thread(threadId: string, given?: Thread): Promise<Got<{ thread: Thread | null; messages: ThreadMessage[] }>> {
      let t = given ?? null;
      if (!t) {
        // Opened from an alert with only an id: look through the newest inbox pages.
        let cursor: string | undefined;
        for (let pageNo = 0; pageNo < 4 && !t; pageNo++) {
          const raw = await listRaw("/api/v1/studio/inbox", { cursor, filter: "all", limit: 50 });
          if (!raw) return { ready: false };
          const page = pageOf<ServerMessage>(raw, "messages");
          t = page.items.map(threadIn).find((m) => m.id === threadId) ?? null;
          if (!page.nextCursor) break;
          cursor = page.nextCursor;
        }
      }
      if (t && !t.unread) return { ready: true, item: { thread: t, messages: t.body ? [{ id: t.id, from: t.contactName, body: t.body, sentAt: t.updatedAt, direction: "in" }] : [] } };
      if (t) await send("PATCH", `/api/studio/messages/${id(threadId)}`, { read: true }).catch(() => undefined);
      return { ready: true, item: { thread: t ? { ...t, unread: false } : null, messages: t?.body ? [{ id: t.id, from: t.contactName, body: t.body, sentAt: t.updatedAt, direction: "in" }] : [] } };
    },
    /** PATCH /api/studio/messages/{id} { read } */
    markMessage: (messageId: string, read: boolean) => send<{ ok: true }>("PATCH", `/api/studio/messages/${id(messageId)}`, { read }),
    /** DELETE /api/studio/messages/{id} */
    deleteMessage: (messageId: string) => send<{ ok: true }>("DELETE", `/api/studio/messages/${id(messageId)}`),
    /** GET /api/v1/studio/projects: the board. */
    async projects(): Promise<Listed<Project>> {
      const r = await list<ServerProject>("/api/v1/studio/projects", "projects");
      return r.ready ? { ready: true, items: r.items.map(projectIn), nextCursor: null } : r;
    },
    /** No single-project read on the server: found on the board. Notes stay unknown (they live on the web). */
    async project(projectId: string): Promise<Got<Project>> {
      const r = await list<ServerProject>("/api/v1/studio/projects", "projects", { archived: 1 });
      if (!r.ready) return r;
      const p = r.items.find((x) => x.id === projectId);
      if (!p) throw new ApiError("That project isn't there any more.", 404, { error: "Not found" });
      return { ready: true, item: projectIn(p) };
    },
    /** GET /api/v1/studio/contacts */
    async contacts(q: { cursor?: string; q?: string } = {}): Promise<Listed<Contact>> {
      const r = await list<ServerContact>("/api/v1/studio/contacts", "contacts", { cursor: q.cursor, q: q.q, limit: 100 });
      return r.ready ? { ready: true, items: r.items.map(contactIn), nextCursor: r.nextCursor } : r;
    },
    /** GET /api/v1/studio/contacts/{id} */
    async contact(contactId: string): Promise<Got<Contact>> {
      const r = await one<ServerContact>(`/api/v1/studio/contacts/${id(contactId)}`, "contact");
      return r.ready ? { ready: true, item: contactIn(r.item) } : r;
    },

    // ------------------------------------------------------------ reads that exist today
    /** src/app/api/studio/notifications/route.ts GET */
    notifications: () => get<{ unread: number; items: Notification[] }>("/api/studio/notifications"),
    /** src/app/api/studio/notifications/route.ts POST { id } or { all: true } */
    markNotificationRead: (notificationId: string) => send<{ ok: true }>("POST", "/api/studio/notifications", { id: notificationId }),
    markAllNotificationsRead: () => send<{ ok: true }>("POST", "/api/studio/notifications", { all: true }),
    /** src/app/api/studio/project-stages/route.ts GET */
    async stages(): Promise<Stage[]> {
      const r = await get<{ stages: Stage[] }>("/api/studio/project-stages");
      return Array.isArray(r.stages) ? r.stages : [];
    },
    /** src/app/api/studio/invoices/[id]/route.ts GET (computed totals only) */
    async invoiceTotals(invoiceId: string): Promise<Totals> {
      return (await get<{ totals: Totals }>(`/api/studio/invoices/${id(invoiceId)}`)).totals;
    },

    // ------------------------------------------------------------ bookings
    /** src/app/api/studio/bookings/route.ts POST (custom session, no session type) */
    createBooking: (b: NewBooking) =>
      send<{ id: string; status: string; delivery: string; manageUrl: string }>("POST", "/api/studio/bookings", {
        mode: b.mode ?? "CONFIRMED",
        ...(b.contactId ? { contactId: b.contactId } : { clientName: b.clientName ?? "", clientEmail: b.clientEmail ?? "", clientPhone: b.clientPhone ?? "" }),
        title: b.title,
        date: b.date,
        time: b.time,
        durationMin: b.durationMin,
        priceCents: b.priceCents,
        notes: b.notes ?? "",
        sendConfirmation: b.sendConfirmation !== false,
      }),
    /** src/app/api/studio/bookings/[id]/route.ts PATCH */
    cancelBooking: (bookingId: string) => send<{ ok: true }>("PATCH", `/api/studio/bookings/${id(bookingId)}`, { status: "CANCELLED" }),
    completeBooking: (bookingId: string) => send<{ ok: true }>("PATCH", `/api/studio/bookings/${id(bookingId)}`, { status: "COMPLETED" }),
    saveBookingNotes: (bookingId: string, notes: string) => send<{ ok: true }>("PATCH", `/api/studio/bookings/${id(bookingId)}`, { notes }),
    /** src/app/api/studio/bookings/[id]/approval/route.ts POST { decision, message } */
    decideBooking: (bookingId: string, decision: "approve" | "decline", message = "") =>
      send<{ ok: true; status: string; delivery: string }>("POST", `/api/studio/bookings/${id(bookingId)}/approval`, { decision, message }),

    // ------------------------------------------------------------ invoices
    /** src/app/api/studio/invoices/route.ts POST */
    createInvoice: (b: { bookingId?: string; contactId?: string; title?: string }) => send<{ id: string }>("POST", "/api/studio/invoices", b),
    /** src/app/api/studio/invoices/[id]/route.ts PATCH (fields) */
    updateInvoice: (invoiceId: string, b: { title?: string; items?: LineItem[]; dueDate?: string; contactId?: string | null }) =>
      send<{ ok: true }>("PATCH", `/api/studio/invoices/${id(invoiceId)}`, b),
    /** PATCH { action: "send" } emails the client a payment link (drafts only). */
    sendInvoice: (invoiceId: string) => send<{ ok: true }>("PATCH", `/api/studio/invoices/${id(invoiceId)}`, { action: "send" }),
    /** PATCH { action: "markPaid" }: money received outside Pixora (cash, cheque). Settles the whole balance. */
    markInvoicePaid: (invoiceId: string) => send<{ ok: true }>("PATCH", `/api/studio/invoices/${id(invoiceId)}`, { action: "markPaid" }),
    cancelInvoice: (invoiceId: string) => send<{ ok: true }>("PATCH", `/api/studio/invoices/${id(invoiceId)}`, { action: "cancel" }),

    // ------------------------------------------------------------ documents
    /** src/app/api/studio/contracts/route.ts POST */
    createContract: (b: { title: string; contactId?: string; templateId?: string }) => send<{ id: string }>("POST", "/api/studio/contracts", b),
    /** src/app/api/studio/contracts/[id]/route.ts PATCH (title and client only before anyone signs) */
    updateContract: (contractId: string, b: { title?: string; body?: string; contactId?: string | null }) => send<{ ok: true }>("PATCH", `/api/studio/contracts/${id(contractId)}`, b),
    sendContract: (contractId: string) => send<{ ok: true }>("PATCH", `/api/studio/contracts/${id(contractId)}`, { action: "send" }),
    /** src/app/api/studio/questionnaires/route.ts POST */
    createQuestionnaire: (b: { name: string; kind?: "STANDARD" | "FEEDBACK" }) => send<{ id: string }>("POST", "/api/studio/questionnaires", b),
    /** src/app/api/studio/questionnaires/[id]/route.ts PATCH */
    renameQuestionnaire: (qId: string, name: string) => send<{ ok: true }>("PATCH", `/api/studio/questionnaires/${id(qId)}`, { name }),
    /** src/app/api/studio/questionnaires/[id]/send/route.ts POST { contactId } or { email, name } */
    sendQuestionnaire: (qId: string, to: { contactId: string } | { email: string; name: string }) =>
      send<{ ok: true; link: string; delivery: string }>("POST", `/api/studio/questionnaires/${id(qId)}/send`, to),
    /** src/app/api/studio/quotes/route.ts POST */
    createQuote: (b: { title: string; contactId?: string }) => send<{ id: string }>("POST", "/api/studio/quotes", b),
    /** src/app/api/studio/quotes/[id]/route.ts PATCH */
    updateQuote: (quoteId: string, b: { title?: string; contactId?: string | null; items?: LineItem[] }) => send<{ ok: true }>("PATCH", `/api/studio/quotes/${id(quoteId)}`, b),
    sendQuote: (quoteId: string) => send<{ ok: true }>("PATCH", `/api/studio/quotes/${id(quoteId)}`, { action: "send" }),

    // ------------------------------------------------------------ inbox
    /** src/app/api/studio/messages/send/route.ts POST { to, name, subject, body } */
    sendMessage: (m: { to: string; name?: string; subject: string; body: string }) =>
      send<{ ok: true; delivered: boolean; note: string }>("POST", "/api/studio/messages/send", { to: m.to.trim(), name: m.name ?? "", subject: m.subject.trim(), body: m.body }),

    // ------------------------------------------------------------ projects and contacts
    /** src/app/api/studio/projects/[id]/route.ts PATCH */
    setProjectStage: (projectId: string, stage: string) => send<{ ok: true; feedback: string }>("PATCH", `/api/studio/projects/${id(projectId)}`, { stage }),
    /** Notes are one text on the server, so the app sends the whole text with the new note added. */
    saveProjectNotes: (projectId: string, notes: string) => send<{ ok: true }>("PATCH", `/api/studio/projects/${id(projectId)}`, { notes }),
    /** src/app/api/studio/contacts/[id]/notes/route.ts POST { body } */
    addContactNote: (contactId: string, body: string) => send<{ id: string }>("POST", `/api/studio/contacts/${id(contactId)}/notes`, { body }),

    // ------------------------------------------------------------ push alerts (D12)
    /** src/app/api/push/devices/route.ts -> src/lib/push-routes.ts */
    pushDevices: () => get<{ devices: PushDevice[]; ready: { web: boolean; ios: boolean; android: boolean } }>("/api/push/devices"),
    registerPush: (b: PushRegisterBody) => send<{ ok: true; device: PushDevice; ready: { ios: boolean; android: boolean } }>("POST", "/api/push/devices", b),
    removePush: (token: string) => send<{ ok: true; removed: number }>("DELETE", "/api/push/devices", { token }),
    /** src/app/api/push/test/route.ts POST */
    testPush: () => send<{ ok: boolean; sent: number }>("POST", "/api/push/test"),

    // ------------------------------------------------------------ Tap to Pay (D13)
    /** src/app/api/v1/terminal/location/route.ts GET; 409 means card payments aren't connected. */
    async terminalStatus(): Promise<TerminalStatus> {
      try {
        const r = await get<{ location: string | null }>("/api/v1/terminal/location");
        return { connected: true, location: r.location ?? null };
      } catch (e) {
        if (e instanceof ApiError && e.status === 409) return { connected: false, message: e.message };
        throw e;
      }
    },
    /** POST the studio address once; the server remembers the Stripe location. */
    saveTerminalLocation: (a: TerminalAddress) =>
      send<{ location: string; existing?: boolean }>("POST", "/api/v1/terminal/location", {
        displayName: a.displayName ?? "",
        line1: a.line1.trim(),
        city: a.city.trim(),
        state: a.state.trim(),
        postalCode: a.postalCode.trim(),
        country: (a.country || "US").toUpperCase(),
      }),
    /** src/app/api/v1/terminal/connection-token/route.ts POST -> { secret } */
    async terminalConnectionToken(): Promise<{ secret: string; location: string | null; mode: "test" | "live" | null }> {
      const r = await send<{ secret?: string; location?: string | null; mode?: string | null }>("POST", "/api/v1/terminal/connection-token");
      if (!r.secret) throw new ApiError("Pixora didn't send a card reader key. Please try again.", 502);
      return { secret: r.secret, location: r.location ?? null, mode: r.mode === "live" ? "live" : r.mode === "test" ? "test" : null };
    },
    /** src/app/api/v1/terminal/payment-intent/route.ts POST */
    terminalPaymentIntent: (b: { invoiceId: string; tipCents?: number } | { bookingId: string; tipCents?: number }) =>
      send<PaymentIntentAnswer>("POST", "/api/v1/terminal/payment-intent", b),
  };
}

export type StudioApi = ReturnType<typeof createStudioApi>;
