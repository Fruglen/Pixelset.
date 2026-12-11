// Gallery build 2026-12-11 (G95): sort a shoot into collections with QR cards.
//
// Each collection has a card with a QR code. At the shoot the photographer
// photographs a client's card, then that client's photos, then the next card,
// and so on. On upload the cards are read and every photo goes to the
// collection whose card came before it. The card photos are not uploaded.

const PREFIX = "PIXORA-GALLERY:";

export function matchCode(collectionId: string): string {
  return `${PREFIX}${collectionId}`;
}

export function parseMatchCode(text: string | null | undefined): string | null {
  if (!text || !text.startsWith(PREFIX)) return null;
  const id = text.slice(PREFIX.length).trim();
  return /^[\w-]{5,40}$/.test(id) ? id : null;
}

export interface ScannedFile {
  name: string;
  /** Collection id read from a card in this photo, or null for a normal photo. */
  card: string | null;
}

export interface MatchPlan {
  groups: { collectionId: string; files: string[] }[];
  /** Photos before the first card: nobody to give them to. */
  unmatched: string[];
  /** Card photos, left out of the upload. */
  cards: string[];
  /** Cards for a collection this account does not have. */
  unknownCards: string[];
}

/** Files must already be in shooting order (file name or capture time). */
export function planMatches(files: ScannedFile[], knownIds: string[]): MatchPlan {
  const known = new Set(knownIds);
  const groups = new Map<string, string[]>();
  const plan: MatchPlan = { groups: [], unmatched: [], cards: [], unknownCards: [] };
  let current: string | null = null;
  for (const f of files) {
    if (f.card) {
      plan.cards.push(f.name);
      if (known.has(f.card)) {
        current = f.card;
        if (!groups.has(current)) groups.set(current, []);
      } else {
        current = null;
        plan.unknownCards.push(f.name);
      }
      continue;
    }
    if (current) groups.get(current)!.push(f.name);
    else plan.unmatched.push(f.name);
  }
  plan.groups = Array.from(groups.entries()).map(([collectionId, list]) => ({ collectionId, files: list }));
  return plan;
}
