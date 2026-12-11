// Photos for the 3D landing page. Every one is Glen's own work (Future MK
// Photos), resized to webp in public/marketing/px. Kept free of young
// children on purpose: this page is public.

export interface Photo {
  id: string;
  src: string;
  alt: string;
  w: number;
  h: number;
}

const p = (id: string, w: number, h: number, alt: string): Photo => ({ id, src: `/marketing/px/${id}.webp`, alt, w, h });

export const PHOTO: Record<string, Photo> = Object.fromEntries(
  [
    p("wd-groomsmen", 1000, 1000, "Groom and groomsmen in purple agbada"),
    p("wd-kiss", 800, 1000, "Couple in purple traditional attire sharing a kiss"),
    p("wd-navy", 800, 1000, "Bride and groom in navy dress whites"),
    p("wd-terence", 1024, 683, "Couple embracing outdoors"),
    p("liquid-events", 1024, 695, "Proposal in front of a white flower wall"),
    p("ev-table", 1024, 683, "Reception place setting with gold cutlery"),
    p("ev-vera", 1024, 683, "Woman in a pink gown beside giant 50 balloons"),
    p("ev-leo", 683, 1024, "Man in a white suit beside a 40 balloon"),
    p("ev-convention", 683, 1024, "Guest in a blue patterned dress"),
    p("ev-sorority", 1024, 683, "Large group on a staircase"),
    p("ev-andin", 1024, 683, "Graduate in a gold stole on a white sofa"),
    p("pt-arlette", 819, 1024, "Woman in a black gown on a gold backdrop"),
    p("pt-blue-gown", 1024, 643, "Maternity portrait in a flowing blue gown"),
    p("pt-flower-maternity", 819, 1024, "Black and white maternity portrait framed by a flower"),
    p("pt-pink-maternity", 1024, 683, "Maternity portrait in pink tulle"),
    p("pt-lilac", 765, 1024, "Woman in a lilac dress in an arched studio"),
    p("pt-red-cake", 608, 760, "Birthday portrait with a lit cake"),
    p("pt-blu", 1024, 683, "Portrait in silver sequins"),
    p("pt-daisy", 1024, 683, "Woman by the water in a jersey"),
    p("face-1", 520, 520, "Man smiling in a grey suit"),
    p("face-2", 520, 520, "Man in a navy suit and glasses"),
    p("face-3", 520, 520, "Woman with her hands over her mouth"),
    p("face-4", 520, 520, "Close beauty portrait"),
    p("face-5", 520, 520, "Man in sunglasses against a blue sky"),
    p("face-6", 520, 520, "Smiling woman with braids"),
    p("hs-navy-full", 746, 1024, "Full-length portrait in a navy suit"),
    p("hs-pink-suit", 683, 1024, "Man in a red blazer holding a football"),
    p("hs-white-suit", 1024, 576, "Man in a white double-breasted suit"),
    p("hs-team-medical", 1024, 683, "Two doctors in a clinic"),
    p("hero-retouched", 864, 1024, "Man in a blue suit, seated"),
    p("strip-headshots", 677, 1024, "Man in a navy suit in the studio"),
    p("ct-clothing", 819, 1024, "Streetwear model on a studio cube"),
    p("ct-night", 683, 1024, "Woman at night with city lights"),
    p("strip-content", 677, 1024, "Woman on a wooden staircase"),
  ].map((ph) => [ph.id, ph]),
);

const pick = (ids: string[]) => ids.map((id) => PHOTO[id]);

/** The floating proof stack in the hero. */
export const HERO_PHOTOS = pick([
  "wd-kiss", "pt-arlette", "face-6", "wd-navy", "ev-vera", "pt-flower-maternity", "hs-white-suit",
  "wd-groomsmen", "pt-lilac", "face-2", "liquid-events", "ct-night", "pt-blue-gown", "ev-leo",
  "face-4", "wd-terence",
]);

/** Sets on the client gallery light table (12 frames each). */
export const GALLERY_SETS: { id: string; label: string; photos: Photo[] }[] = [
  {
    id: "wedding",
    label: "Wedding",
    photos: pick([
      "wd-groomsmen", "wd-kiss", "wd-navy", "wd-terence", "liquid-events", "ev-table",
      "face-1", "face-6", "pt-arlette", "hs-white-suit", "pt-lilac", "face-3",
    ]),
  },
  {
    id: "portraits",
    label: "Portraits",
    photos: pick([
      "pt-arlette", "pt-lilac", "pt-blu", "face-4", "face-6", "pt-red-cake",
      "ct-night", "strip-content", "ct-clothing", "pt-daisy", "face-3", "face-5",
    ]),
  },
  {
    id: "events",
    label: "Events",
    photos: pick([
      "ev-vera", "ev-leo", "ev-sorority", "ev-convention", "ev-andin", "ev-table",
      "liquid-events", "hs-team-medical", "hs-pink-suit", "hs-navy-full", "hero-retouched", "strip-headshots",
    ]),
  },
];

/** Films on the screening-room carousel. Each plays as a slideshow of its photos. */
export const FILMS: { id: string; title: string; kind: string; photos: Photo[] }[] = [
  { id: "f1", title: "Purple and gold wedding", kind: "Wedding", photos: pick(["wd-groomsmen", "wd-kiss", "ev-table", "liquid-events"]) },
  { id: "f2", title: "Navy whites", kind: "Wedding", photos: pick(["wd-navy", "wd-terence", "pt-lilac"]) },
  { id: "f3", title: "Maternity session", kind: "Portrait", photos: pick(["pt-blue-gown", "pt-flower-maternity", "pt-pink-maternity"]) },
  { id: "f4", title: "Milestone birthdays", kind: "Event", photos: pick(["ev-vera", "ev-leo", "pt-red-cake", "face-3"]) },
  { id: "f5", title: "Studio headshots", kind: "Headshots", photos: pick(["face-1", "face-2", "face-5", "hs-white-suit", "hero-retouched"]) },
  { id: "f6", title: "Evening portraits", kind: "Portrait", photos: pick(["pt-arlette", "pt-blu", "face-4", "face-6", "ct-night"]) },
  { id: "f7", title: "Big night out", kind: "Event", photos: pick(["ev-sorority", "ev-convention", "ev-andin", "hs-pink-suit"]) },
  { id: "f8", title: "Street and style", kind: "Brand", photos: pick(["ct-clothing", "strip-content", "pt-daisy", "hs-navy-full"]) },
];
