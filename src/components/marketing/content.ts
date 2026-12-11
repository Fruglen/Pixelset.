// Content for the Pixora public pages. Kept in one place so copy, imagery and
// proof can be updated without touching layout code.

import type { AccordionPanel } from "./image-accordion";

const img = (name: string) => `/marketing/px/${name}.webp`;

/** Hero accordion: real client work (sample photography by Future MK Photos). */
export const HERO_PANELS: AccordionPanel[] = [
  { src: img("wd-terence"), alt: "Bride and groom together outside the venue", label: "Weddings", caption: "A full wedding day, photos and film in one link" },
  { src: img("pt-arlette"), alt: "Portrait in a black gown against a warm golden backdrop", label: "Portraits", caption: "Proofing with favorites and per-photo notes" },
  { src: img("pt-flower-maternity"), alt: "Black and white maternity portrait framed by a large flower", label: "Maternity", caption: "Private sets only the family can unlock" },
  { src: img("ev-sorority"), alt: "A large group of sorority sisters posing on a staircase", label: "Events", caption: "Hundreds of guests, one PIN-protected download" },
  { src: img("wd-groomsmen"), alt: "Groomsmen in matching purple traditional attire", label: "Groups", caption: "Prints and albums ordered from the gallery" },
  { src: img("ev-andin"), alt: "Graduate in cap stole seated on a white sofa", label: "Graduation", caption: "Delivered to phones as an installable app" },
];

/** Images used in the in-page gallery mock (ordered for a masonry layout). */
export const MOCK_GALLERY = [
  { src: img("strip-content"), alt: "Portrait on a wooden staircase among plants", ratio: 677 / 1024 },
  { src: img("ev-table"), alt: "Reception table setting with gold cutlery", ratio: 1024 / 683 },
  { src: img("wd-kiss"), alt: "Couple sharing a kiss", ratio: 800 / 1000 },
  { src: img("wd-terence"), alt: "Bride and groom outside the venue", ratio: 1024 / 683 },
  { src: img("wd-navy"), alt: "Bride and groom in navy dress uniform", ratio: 800 / 1000 },
  { src: img("ev-vera"), alt: "Birthday guest in pink beside lit 50 marquee numbers", ratio: 1024 / 683 },
  { src: img("pt-lilac"), alt: "Portrait in a lilac suit in an arched room", ratio: 765 / 1024 },
];

/**
 * Testimonials slot. Only real, attributable quotes from photographers who use
 * Pixora go here; the section stays hidden while this list is empty.
 */
export const TESTIMONIALS: { quote: string; name: string; studio: string; photo?: string }[] = [];

export const GALLERY_FEATURES = [
  {
    title: "Favorites that become orders",
    body: "Clients build named favorite lists with notes on each photo. You set selection limits, then copy the picks into Lightroom as a filename list.",
  },
  {
    title: "Comments on the exact frame",
    body: "Feedback lands on the photo it is about, so retouch requests and album choices never get lost in an email thread.",
  },
  {
    title: "Downloads on your terms",
    body: "Original, high-res or web sizes. Single photos or download-all, a 4-digit PIN with use limits, and a free-download cap per client.",
  },
  {
    title: "Private by default",
    body: "Gallery passwords, email registration, private photos and client-exclusive sets that only the right people can unlock.",
  },
  {
    title: "Expiry and reminders",
    body: "Galleries can close on a date you choose, with a reminder so clients download before the deadline instead of after it.",
  },
  {
    title: "Every view, logged",
    body: "See who opened the gallery, what they favorited, commented on and downloaded, collection by collection.",
  },
];

export const FAQ = [
  {
    q: "Do my clients need an account to see their gallery?",
    a: "No. You send a link. You can add a password, ask for an email address before entry, or keep the gallery open. Clients only use an email when they save favorites or comment, so you know who picked what.",
  },
  {
    q: "Can I deliver video, not just photos?",
    a: "Yes. Videos upload into the same collection as the photos, play inside the gallery on phones, laptops and big screens, and can be downloaded when you allow it. Video downloads have their own on and off switch, separate from photos.",
  },
  {
    q: "How do downloads work?",
    a: "You choose which sizes are offered (original, high-res 3600px, web 2048px and smaller), whether download-all is available, and whether a PIN is required. A free-download cap limits how many distinct photos a client can take without buying.",
  },
  {
    q: "Can clients buy prints from the gallery?",
    a: "Yes. Attach a price sheet to a collection and clients can order prints, canvas, albums and digital downloads while they browse. Coupons and gift cards are built in.",
  },
  {
    q: "Is there a free plan?",
    a: "Yes. The Free plan includes unlimited galleries and a print store. The one paid plan is $10 a month: it removes Pixora branding and adds your own domain, full-size downloads and video. See the pricing page for the full list.",
  },
  {
    q: "Does Pixora do websites and bookings too?",
    a: "Yes. Alongside the gallery there is a website builder, and a Studio Manager for session bookings, contracts, invoices and questionnaires. Start with galleries and add the rest when you need it.",
  },
];
