import { signingState } from "./contract-docs";

// The client's side of a booking's contract. A contract can need more than
// the client's signature (a second signer, the photographer's
// countersignature, see contract-docs.ts), but the client's own step is done
// the moment they sign: their booking must not wait on someone else.

export interface ClientContractLike {
  status: string;
  signedAt: Date | string | null;
  secondSignerEmail?: string;
  secondSignedAt?: Date | string | null;
  requireBusinessSignature?: boolean;
  businessSignedAt?: Date | string | null;
}

/** True once the client has signed (or the contract is fully signed). */
export function clientSignedContract(c: ClientContractLike | null | undefined): boolean {
  if (!c) return true;
  return !!c.signedAt || c.status === "SIGNED";
}

export type ClientContractState = "TO_SIGN" | "WAITING_SECOND" | "WAITING_PHOTOGRAPHER" | "SIGNED";

export function clientContractState(c: ClientContractLike): ClientContractState {
  if (!clientSignedContract(c)) return "TO_SIGN";
  if (c.status === "SIGNED") return "SIGNED";
  const s = signingState({
    status: c.status,
    signedAt: c.signedAt ?? new Date(0),
    secondSignerEmail: c.secondSignerEmail ?? "",
    secondSignedAt: c.secondSignedAt ?? null,
    requireBusinessSignature: !!c.requireBusinessSignature,
    businessSignedAt: c.businessSignedAt ?? null,
  });
  if (s.complete) return "SIGNED";
  if (s.waitingOn.includes("SECOND")) return "WAITING_SECOND";
  return "WAITING_PHOTOGRAPHER";
}

/** The words the client sees next to their contract. */
export function clientContractLabel(c: ClientContractLike): string {
  switch (clientContractState(c)) {
    case "TO_SIGN":
      return "Ready for your signature";
    case "WAITING_SECOND":
      return "Signed by you, waiting for the second signer";
    case "WAITING_PHOTOGRAPHER":
      return "Signed by you, waiting for the photographer's signature";
    default:
      return "Signed";
  }
}
