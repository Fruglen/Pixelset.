// GLE-145: pairing codes for the TV browser experience (/tv). Six characters
// from an alphabet without lookalikes (no 0/O, no 1/I), so a code read off a
// phone screen types correctly on a TV remote. 31^6 is about 887 million codes.
// No Node imports: the normaliser is also used by the /tv client component.

export const TV_CODE_ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const TV_CODE_LENGTH = 6;

export function generateTvCode(): string {
  // Rejection sampling keeps every character equally likely (256 is not a multiple of 31).
  const limit = 256 - (256 % TV_CODE_ALPHABET.length);
  let code = "";
  const bytes = new Uint8Array(TV_CODE_LENGTH * 2);
  while (code.length < TV_CODE_LENGTH) {
    globalThis.crypto.getRandomValues(bytes);
    for (let i = 0; i < bytes.length && code.length < TV_CODE_LENGTH; i++) {
      if (bytes[i] < limit) code += TV_CODE_ALPHABET[bytes[i] % TV_CODE_ALPHABET.length];
    }
  }
  return code;
}

/** Upper-cases and strips spaces/dashes. The alphabet has no lookalikes, so nothing is remapped. */
export function normalizeTvCode(raw: string): string {
  return raw.toUpperCase().replace(/[\s-]/g, "").slice(0, TV_CODE_LENGTH);
}

/** True for a complete, well-formed code (after normalizeTvCode). */
export function isTvCode(code: string): boolean {
  if (code.length !== TV_CODE_LENGTH) return false;
  for (let i = 0; i < code.length; i++) if (!TV_CODE_ALPHABET.includes(code[i])) return false;
  return true;
}
