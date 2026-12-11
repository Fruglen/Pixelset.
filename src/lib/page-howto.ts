// Complaint fix 2 (Dec 11 2026): a short how-to on every dashboard screen.
//
// Photographers said they were left to work things out alone. The Help button
// that sits on every dashboard page now opens with "On this page": two or three
// plain steps for the screen they are on, a link to the full guide when there
// is one, and the support form. Entries are matched by path, most specific
// first; anything not listed falls back to its product's entry.

export interface PageHowTo {
  title: string;
  steps: string[];
  guide?: string; // id in help-guides.ts
}

interface Entry extends PageHowTo {
  re: RegExp;
}

const ID = "[^/]+";

const ENTRIES: Entry[] = [
  // Client Gallery
  { re: new RegExp(`^/collections/${ID}/settings`), title: "Collection settings", steps: ["Each tab changes one part of this gallery: general, privacy, downloads, favorites, store and more.", "Changes save when you press Save at the bottom of the tab.", "Sales emails, expiry and reminders are on the General tab."], guide: "gallery-privacy" },
  { re: new RegExp(`^/collections/${ID}/activities`), title: "Gallery activity", steps: ["See who viewed, registered, downloaded, favorited and ordered in this gallery.", "Filter by kind of activity to find one client's actions.", "Emails the app sent for this gallery are listed here too."] },
  { re: /^\/collections\/tools\/qr-match/, title: "Match photos with QR cards", steps: ["Photograph each person's QR card before their photos.", "Upload the shoot, and the photos after each card are matched to that person.", "Check the matches, then send each person their own photos."] },
  { re: /^\/collections\/tools/, title: "Gallery tools", steps: ["Connect Lightroom, make an API token or use the bulk tools from here.", "Each card says what it needs before it works."], guide: "connect-lightroom" },
  { re: /^\/collections\/presets/, title: "Presets", steps: ["A preset saves gallery settings you use again and again.", "Pick a preset when you create a collection, or apply it to several at once."], guide: "presets-bulk" },
  { re: /^\/collections\/marketing\/contacts/, title: "Marketing contacts", steps: ["Everyone who joined your list from a gallery, signup page or checkout is here.", "Search, add or import contacts. People who unsubscribed are marked and never emailed."], guide: "campaigns" },
  { re: /^\/collections\/marketing\/signup/, title: "Signup page", steps: ["Make a page where people join your email list.", "Share its link on social media or your website."] },
  { re: /^\/collections\/marketing/, title: "Marketing", steps: ["Grow your email list from galleries and send campaigns to it.", "Open Contacts to see who joined and where they came from."], guide: "campaigns" },
  { re: /^\/collections\/storage/, title: "Storage", steps: ["See how much space your photos and videos use.", "The biggest collections are listed first, so you know what to tidy."] },
  { re: /^\/collections\/trash/, title: "Trash", steps: ["Deleted collections wait here before they are removed for good.", "Restore one to bring it back exactly as it was."] },
  { re: /^\/collections\/(folders|starred|library|homepage)/, title: "Organise your galleries", steps: ["Group collections into folders, star the ones you use most, and choose which show on your gallery homepage."] },
  { re: /^\/collections\/settings/, title: "Gallery defaults", steps: ["Settings here apply to new collections, such as watermark, downloads and email templates.", "Each collection can still change its own settings."], guide: "gallery-downloads" },
  { re: new RegExp(`^/collections/${ID}`), title: "Your collection", steps: ["Drag photos and videos onto the page to upload them. Uploads keep going in the background.", "Use sets to split the gallery into parts, and pick a cover photo.", "Set the status to Published, then press Share to send the link to your client."], guide: "first-gallery" },
  { re: /^\/collections/, title: "Client Gallery", steps: ["Each collection is one client gallery with its own link.", "Press New collection to start one, or open a collection to upload and share."], guide: "first-gallery" },

  // Store
  { re: /^\/store\/orders/, title: "Orders", steps: ["Every order from your galleries is listed here, newest first.", "Open an order to see what was bought, the payout, and to mark an offline payment as paid."], guide: "store-basics" },
  { re: /^\/store\/price-sheets/, title: "Price sheets", steps: ["A price sheet is the list of products and prices a gallery sells.", "Make one, then choose it in a collection's store settings."], guide: "store-basics" },
  { re: /^\/store\/products/, title: "Products", steps: ["Add prints, albums, digital downloads and other products.", "Set your price and see the lab cost, so you know your profit."], guide: "store-basics" },
  { re: /^\/store\/(coupons|gift-cards)/, title: "Coupons and gift cards", steps: ["Make a code for a discount or a gift card, with an end date if you want one.", "There is no platform fee on items a coupon makes free."] },
  { re: /^\/store\/(shipping|taxes)/, title: "Shipping and taxes", steps: ["Set what clients pay for shipping and which taxes apply.", "These show at checkout before the client pays."] },
  { re: /^\/store\/settings/, title: "Store settings", steps: ["Turn the store on, choose how clients pay and set your store currency.", "Connect Stripe to take card payments straight into your account."], guide: "store-basics" },
  { re: /^\/store/, title: "Store", steps: ["Sell prints and products from your client galleries.", "Start with a price sheet, then turn the store on in a collection."], guide: "store-basics" },

  // Studio Manager
  { re: /^\/studio\/invoices\/settings/, title: "Invoice settings", steps: ["Set your currency, tax rates, payment terms and the details on every invoice."] },
  { re: /^\/studio\/invoices/, title: "Invoices", steps: ["Make an invoice, add items and a payment schedule, then send it.", "Clients pay online by card, or you record cash, check or bank payments yourself."], guide: "studio-documents" },
  { re: /^\/studio\/(contracts|quotes|questionnaires|forms|templates)/, title: "Documents", steps: ["Start from a template or a blank document.", "Send it to a client by email. You are told when it is viewed, signed or answered."], guide: "studio-documents" },
  { re: /^\/studio\/(sessions|availability|calendar|coupons)/, title: "Booking", steps: ["Make a session type with its length, price and booking questions.", "Set your working hours, then share the booking link so clients pick a time."], guide: "studio-booking" },
  { re: /^\/studio\/inbox/, title: "Inbox", steps: ["Messages from your website, bookings, documents and payments land here.", "Reply by email from here, or open the client's record."] },
  { re: /^\/studio\/(contacts|projects)/, title: "Clients and projects", steps: ["Every client gets a record with their bookings, documents, invoices and notes.", "Projects follow a job from inquiry to delivery."] },
  { re: /^\/studio\/automations/, title: "Automations", steps: ["An automation sends an email or reminder for you when something happens, such as a booking or an unpaid invoice.", "Switch each one on or off, and edit its wording."], guide: "studio-automations" },
  { re: /^\/studio\/campaigns/, title: "Email campaigns", steps: ["Write an email, choose who gets it, and send now or schedule it.", "Each email carries an unsubscribe link, and you see opens afterwards."], guide: "campaigns" },
  { re: /^\/studio\/reports/, title: "Studio reports", steps: ["See money in, payouts and transactions for any date range."] },
  { re: /^\/studio/, title: "Studio Manager", steps: ["Run your bookings, documents, invoices and clients from here.", "Today shows what needs you first."], guide: "studio-booking" },

  // Website
  { re: /^\/website\/design/, title: "Website design", steps: ["Pick a look, fonts and colours. The preview changes as you go.", "Press Publish when you are happy, so visitors see it."], guide: "website-basics" },
  { re: /^\/website\/pages/, title: "Pages", steps: ["Add, order and edit the pages of your site.", "Inside a page, add blocks such as galleries, text and contact forms."], guide: "website-basics" },
  { re: /^\/website\/blog/, title: "Blog", steps: ["Write a post with photos and text, then publish or schedule it."] },
  { re: /^\/website\/messages/, title: "Website messages", steps: ["Messages from your contact forms are here and in the Studio inbox."] },
  { re: /^\/website\/(seo|settings|analytics|links|versions|trash)/, title: "Website settings", steps: ["Change your site's address, search settings and other options here.", "Remember to Publish after changes."], guide: "website-basics" },
  { re: /^\/website/, title: "Website", steps: ["Build your portfolio site from pages and blocks.", "Changes stay private until you press Publish."], guide: "website-basics" },

  // Account and the rest
  { re: /^\/settings\/plan/, title: "Plan and billing", steps: ["See your plan, storage and what you pay each month.", "Change or cancel your plan here. A cancelled plan runs to the end of the period you paid for."], guide: "account-plan" },
  { re: /^\/settings\/team/, title: "Team", steps: ["Invite an assistant or second shooter by email.", "Each role can do only what it needs, for example assistants cannot take payments."], guide: "account-team" },
  { re: /^\/settings\/(emails|gallery)/, title: "Email templates", steps: ["Edit the wording of every email the app sends for you.", "Use the {{fields}} shown, such as the gallery name, and they fill in by themselves."], guide: "account-brand-email" },
  { re: /^\/settings\/profile/, title: "Profile", steps: ["Your name, business name, time zone and currency.", "Your currency is used for new invoices, your store and how plan prices are shown."] },
  { re: /^\/settings\/security/, title: "Security", steps: ["Turn on two-step sign in and see every device signed in to your account.", "Sign out a device you do not recognise."] },
  { re: /^\/settings/, title: "Settings", steps: ["Account options for your plan, brand, team, email and security.", "Each product also has its own settings in its menu."], guide: "account-brand-email" },
  { re: /^\/editor/, title: "Photo editor", steps: ["Open a photo, make your changes and save a copy."], guide: "editor-basics" },
  { re: /^\/mobile-app/, title: "Gallery app", steps: ["Turn a gallery into an app your client adds to their phone's home screen.", "Share its link or QR code with the client."] },
  { re: /^\/reports/, title: "Reports", steps: ["See views, downloads, orders and income across your galleries."] },
  { re: /^\/help/, title: "Help centre", steps: ["Search the guides or browse by product.", "Still stuck? Send us a message below."] },
  { re: /^\/(dashboard|welcome)/, title: "Getting around", steps: ["Use the product switcher at the top left to move between Client Gallery, Website, Studio Manager and Store.", "Settings at the bottom of the menu holds your plan, brand and team."], guide: "switch-products" },
];

const FALLBACK: PageHowTo = {
  title: "Getting around",
  steps: ["Use the product switcher at the top left to move between products.", "The help centre has a short guide for every part of Pixora."],
  guide: "switch-products",
};

/** The short how-to for a dashboard path. Never empty. */
export function howToFor(pathname: string): PageHowTo {
  const path = (pathname || "/").split("?")[0];
  const hit = ENTRIES.find((e) => e.re.test(path));
  if (!hit) return FALLBACK;
  return { title: hit.title, steps: hit.steps, guide: hit.guide };
}

/** Every pattern, for tests. */
export const HOWTO_PATTERNS = ENTRIES.map((e) => e.re);

// Complaint fix 2: where support messages go. SUPPORT_EMAIL is the address that
// gets a copy of every message so a person can answer the same day; it falls
// back to the first support inbox owner.
export function supportEmailAddress(): string {
  const direct = (process.env.SUPPORT_EMAIL || "").trim();
  if (direct.includes("@")) return direct;
  const owners = (process.env.SUPPORT_INBOX_EMAILS || "").split(",").map((e) => e.trim()).filter((e) => e.includes("@"));
  return owners[0] || "";
}
