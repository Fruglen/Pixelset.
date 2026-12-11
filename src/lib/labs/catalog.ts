import type { LabId, LabInfo } from "./types";

// Store build (labs builder), Dec 11: the labs a photographer can connect.
//
// Research (official public developer documentation only, checked Dec 11):
// - WHCC publishes an order API: https://www.whcc.com/developer/docs/quick-start/
//   (shipping and packaging: https://www.whcc.com/developer/docs/api/shipping/).
// - Prodigi publishes an order API: https://www.prodigi.com/print-api/docs/v4/
// - ProDPI, Miller's, Mpix, Loxley Colour, Atkins: no public developer
//   documentation was found (ordering is through the lab's own software or
//   partner integrations), so orders go by email.
// - Fujifilm (US) and Fujifilm Canada: Fujifilm's developer program
//   (fujifilmapi.com) is a retail/app partner programme with no public order
//   reference, and the Canadian page sends developers to "Contact Us". Email.
// No endpoint, field name or auth scheme here is guessed: email labs have none.

const EMAIL_COLOR = {
  supported: true,
  note: "Asked for on the order sheet the lab receives. The lab decides whether it applies it.",
};
const EMAIL_PACKAGING =
  "White label packaging is asked for on the order sheet (ship with your studio name, no lab branding, no prices). The lab applies it if your account offers it.";

export const LABS: LabInfo[] = [
  {
    id: "whcc",
    name: "WHCC",
    region: "United States",
    kind: "api",
    docsUrl: "https://www.whcc.com/developer/docs/quick-start/",
    colorCorrection: {
      supported: false,
      note: "WHCC's order API has no colour correction option, so WHCC prints your files as sent.",
    },
    packaging:
      "WHCC drop ship orders always arrive unbranded with no prices in the box. With white label packaging on, Pixora adds your premium packaging choice (box and ribbon) and your return address on the label.",
  },
  {
    id: "prodigi",
    name: "Prodigi",
    region: "UK, Europe, United States, Australia",
    kind: "api",
    docsUrl: "https://www.prodigi.com/print-api/docs/v4/",
    colorCorrection: {
      supported: false,
      note: "Prodigi's order API has no colour correction option, so Prodigi prints your files as sent.",
    },
    packaging:
      "Prodigi ships with no Prodigi branding and no prices. With white label packaging on, Pixora adds your branded insert (a flyer image you give) to each order.",
  },
  { id: "prodpi", name: "ProDPI", region: "United States", kind: "email", colorCorrection: EMAIL_COLOR, packaging: EMAIL_PACKAGING },
  { id: "millers", name: "Miller's", region: "United States", kind: "email", colorCorrection: EMAIL_COLOR, packaging: EMAIL_PACKAGING },
  { id: "mpix", name: "Mpix", region: "United States", kind: "email", colorCorrection: EMAIL_COLOR, packaging: EMAIL_PACKAGING },
  { id: "fujifilm", name: "Fujifilm", region: "United States", kind: "email", colorCorrection: EMAIL_COLOR, packaging: EMAIL_PACKAGING },
  { id: "fujifilm-ca", name: "Fujifilm Canada", region: "Canada", kind: "email", colorCorrection: EMAIL_COLOR, packaging: EMAIL_PACKAGING },
  { id: "loxley", name: "Loxley Colour", region: "United Kingdom", kind: "email", colorCorrection: EMAIL_COLOR, packaging: EMAIL_PACKAGING },
  { id: "atkins", name: "Atkins", region: "United States", kind: "email", colorCorrection: EMAIL_COLOR, packaging: EMAIL_PACKAGING },
];

export function labInfo(id: LabId): LabInfo {
  return LABS.find((l) => l.id === id) ?? LABS[0];
}

/**
 * Lab id from what is stored on a price sheet, store profile or lab order:
 * either an id ("whcc") or a display name ("WHCC", "Miller's", "Fujifilm Canada").
 * Unknown names fall back to WHCC, the default lab of a new store.
 */
export function labIdFrom(value: string | null | undefined): LabId {
  const v = (value ?? "").trim().toLowerCase();
  if (!v) return "whcc";
  const byId = LABS.find((l) => l.id === v);
  if (byId) return byId.id;
  const squash = (s: string) => s.toLowerCase().replace(/[^a-z]/g, "");
  const byName = LABS.find((l) => squash(l.name) === squash(v));
  if (byName) return byName.id;
  if (squash(v).startsWith("fujifilmcanada") || squash(v) === "fujicanada") return "fujifilm-ca";
  if (squash(v).startsWith("miller")) return "millers";
  if (squash(v).startsWith("loxley")) return "loxley";
  if (squash(v).startsWith("atkins")) return "atkins";
  return "whcc";
}

export function isLabId(v: unknown): v is LabId {
  return typeof v === "string" && LABS.some((l) => l.id === v);
}
