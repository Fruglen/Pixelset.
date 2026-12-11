// Screen names and their parameters for the studio app. Plain types only, so
// pure logic (and its tests) can name a destination without React Navigation.
import type { Booking, DocKind, Inquiry, Invoice, StudioDocument, Thread, Project, Contact } from "../api/studio";

export type TabName = "Home" | "Bookings" | "Inbox" | "Money" | "More";

export type TabParamList = {
  Home: undefined;
  Bookings: undefined;
  Inbox: undefined;
  Money: undefined;
  More: undefined;
};

export type RootStackParamList = {
  Tabs: { screen?: TabName } | undefined;
  BookingDetail: { id: string; booking?: Booking };
  NewBooking: { date?: string; contact?: Contact } | undefined;
  Inquiries: undefined;
  InquiryDetail: { inquiry: Inquiry };
  InvoiceDetail: { id: string; invoice?: Invoice };
  NewInvoice: { bookingId?: string; title?: string; clientName?: string; contact?: Contact } | undefined;
  CashPayment: { invoice: Invoice };
  TakePayment: { invoiceId?: string; bookingId?: string; label?: string; dueCents?: number } | undefined;
  TapToPaySetup: undefined;
  Thread: { id: string; thread?: Thread };
  Compose: { to?: string; name?: string; subject?: string; quote?: string } | undefined;
  Documents: { kind?: DocKind } | undefined;
  DocumentDetail: { kind: DocKind; id: string; doc?: StudioDocument };
  NewDocument: { kind: DocKind };
  Projects: undefined;
  ProjectDetail: { id: string; project?: Project };
  Contacts: undefined;
  ContactDetail: { id: string; contact?: Contact };
  Settings: undefined;
};

/** A place in the app, as data (for push taps and the Needs you list). */
export type Route = { [K in keyof RootStackParamList]: { name: K; params?: RootStackParamList[K] } }[keyof RootStackParamList];
