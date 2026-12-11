import { openForOwner, sealForOwner } from "../secret-vault";
import { isLabId } from "./catalog";
import type { LabAccount, LabAccounts } from "./types";

// Store build (labs builder), Dec 11: the photographer's own lab sign-ins,
// sealed with the server key (secret-vault) in StoreProfile.labAccounts.

export function readLabAccounts(sealed: string | null | undefined): LabAccounts {
  if (!sealed) return {};
  const plain = openForOwner(sealed);
  if (!plain) return {};
  try {
    const v = JSON.parse(plain);
    const out: LabAccounts = {};
    for (const [k, a] of Object.entries(v ?? {})) if (isLabId(k) && a && typeof a === "object") out[k] = a as LabAccount;
    return out;
  } catch {
    return {};
  }
}

/** Sealed text to store, or null when the server has no key to seal with. */
export function sealLabAccounts(accounts: LabAccounts): string | null {
  const keys = Object.keys(accounts);
  if (keys.length === 0) return "";
  const sealed = sealForOwner(JSON.stringify(accounts));
  return sealed || null;
}

export function vaultReady(): boolean {
  return Boolean(sealForOwner("check"));
}

/** What the browser may see of an account: never the key itself. */
export function publicAccount(a: LabAccount | undefined) {
  return {
    hasKey: Boolean(a?.apiKey),
    keyHint: a?.apiKey ? `…${a.apiKey.slice(-4)}` : "",
    mode: a?.mode ?? "test",
    shipping: a?.shipping ?? "",
    packagingId: a?.packagingId ?? "",
    returnAddress: a?.returnAddress ?? null,
    insertUrl: a?.insertUrl ?? "",
    orderEmail: a?.orderEmail ?? "",
    accountNumber: a?.accountNumber ?? "",
    checkedAt: a?.checkedAt ?? "",
    checkNote: a?.checkNote ?? "",
  };
}
