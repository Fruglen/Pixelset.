import { customProvider, emailProvider } from "./custom";
import { prodigiProvider } from "./prodigi";
import { whccProvider } from "./whcc";
import type { LabProvider } from "./types";

export const LAB_PROVIDERS: LabProvider[] = [whccProvider, prodigiProvider, customProvider, emailProvider];

export function labProvider(id: string): LabProvider | null {
  return LAB_PROVIDERS.find((p) => p.id === id) ?? null;
}

export interface LabStoreSettings {
  userId: string;
  labEnabled: boolean;
  labProvider: string; // "" | auto | whcc | prodigi | custom | email
  labEndpoint: string;
  labEmail: string;
}

/**
 * Which lab prints an order going to this country. "auto" picks the first
 * connected lab that delivers there (WHCC for the US and Canada, Prodigi for
 * everywhere else), so one store can serve clients in several countries.
 */
export function pickLab(store: LabStoreSettings, country: string): LabProvider | null {
  if (!store.labEnabled) return null;
  const c = (country || "US").toUpperCase();
  const choice = store.labProvider || "auto";
  if (choice !== "auto") return labProvider(choice);
  const serves = (p: LabProvider) => p.countries.length === 0 || p.countries.includes(c);
  const ready = (p: LabProvider) => p.mode() !== null && p.missing(store).length === 0;
  const apiLabs = [whccProvider, prodigiProvider];
  return apiLabs.find((p) => serves(p) && ready(p)) ?? apiLabs.find((p) => serves(p)) ?? null;
}

export interface LabConnection {
  connected: boolean;
  provider: LabProvider | null;
  mode: "live" | "test" | null;
  label: string; // short status for a badge
  note: string; // one plain sentence
  missing: string[];
}

export const LAB_NOT_CONNECTED = "Lab not connected yet";

export function labConnection(store: LabStoreSettings, country = "US"): LabConnection {
  if (!store.labEnabled) {
    return { connected: false, provider: null, mode: null, label: "Lab printing is off", note: "Lab printing is switched off in Store settings, so you print and ship these orders yourself.", missing: [] };
  }
  const provider = pickLab(store, country);
  if (!provider) return { connected: false, provider: null, mode: null, label: LAB_NOT_CONNECTED, note: "No lab delivers to this country yet. The order waits here until one is connected.", missing: [] };
  const missing = provider.missing(store);
  const mode = provider.mode();
  if (missing.length || !mode) {
    return { connected: false, provider, mode: null, label: LAB_NOT_CONNECTED, note: `${provider.name} is chosen but not connected yet. Orders are saved and wait in the queue; nothing is sent or printed. Still needed: ${missing.join(", ")}.`, missing };
  }
  return { connected: true, provider, mode, label: mode === "test" ? `${provider.name} connected (test mode)` : `${provider.name} connected`, note: mode === "test" ? `${provider.name} is connected in test mode: orders are sent to its test system and nothing is printed or billed.` : `${provider.name} is connected. Paid orders are sent to it automatically.`, missing: [] };
}

/** The partner labs photographers ask about, and how Pixora reaches each one. */
export const LAB_DIRECTORY: { name: string; region: string; via: string; api: boolean }[] = [
  { name: "WHCC", region: "United States, Canada", via: "whcc", api: true },
  { name: "Prodigi", region: "UK, Europe, US, Canada, Australia, worldwide", via: "prodigi", api: true },
  { name: "ProDPI", region: "United States", via: "email", api: false },
  { name: "Miller's", region: "United States", via: "email", api: false },
  { name: "Mpix", region: "United States", via: "email", api: false },
  { name: "Fujifilm Canada", region: "Canada", via: "email", api: false },
  { name: "Loxley Colour", region: "UK, Europe", via: "email", api: false },
  { name: "Atkins Pro Lab", region: "Australia, New Zealand", via: "email", api: false },
];

export type { LabProvider, LabJob, LabJobItem, LabAddress, LabStatusUpdate, LabSubmitResult } from "./types";
