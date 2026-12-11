import { db } from "./db";
import { renderSmartFields, type SmartFieldContext } from "./studio";

// Customizable reminder email templates. Defaults below; the photographer can
// edit subject + body per template in Settings > Email Templates. Smart fields
// use the same {{token}} renderer as contracts.

export interface EmailTemplateDef {
  key: string;
  name: string;
  description: string;
  subject: string;
  body: string;
  tokens: string[];
}

export const DEFAULT_TEMPLATES: EmailTemplateDef[] = [
  {
    key: "INVOICE_REMINDER",
    name: "Invoice payment reminder",
    description: "Sent by the invoice-unpaid automation (and manual sends) when a payment is outstanding.",
    subject: "Friendly reminder: invoice {{invoice_number}} from {{business_name}}",
    body: `Hi {{client_name}},

Just a gentle reminder that invoice {{invoice_number}} ({{invoice_amount}}) is still outstanding{{due_phrase}}.

You can view and pay it securely here: {{payment_link}}

Thank you!
{{business_name}}`,
    tokens: ["{{client_name}}", "{{invoice_number}}", "{{invoice_amount}}", "{{due_phrase}}", "{{payment_link}}", "{{business_name}}"],
  },
  {
    key: "GALLERY_NUDGE",
    name: "Gallery favorites nudge",
    description: "Sent when a client viewed their gallery but hasn't picked favorites yet.",
    subject: "Have you picked your favorites from {{gallery_name}}?",
    body: `Hi there,

We noticed you've had a look at your gallery “{{gallery_name}}”, we'd love to know which images you'd like us to focus on.

Open the gallery and tap the heart on your favorites: {{gallery_link}}

Warmly,
{{business_name}}`,
    tokens: ["{{gallery_name}}", "{{gallery_link}}", "{{business_name}}"],
  },
  {
    key: "CONTRACT_RESEND",
    name: "Contract signature reminder",
    description: "Sent by the contract-unsigned automation when a contract has been awaiting signature.",
    subject: "Reminder: your contract from {{business_name}} is awaiting signature",
    body: `Hi {{client_name}},

The contract “{{contract_title}}” is still waiting for your signature. It only takes a minute:

{{signing_link}}

If anything looks off, just reply and we'll sort it out.

{{business_name}}`,
    tokens: ["{{client_name}}", "{{contract_title}}", "{{signing_link}}", "{{business_name}}"],
  },
  {
    key: "GALLERY_EXPIRY",
    name: "Gallery expiry reminder",
    description: "Sent when a gallery with the expiry-reminder flag is close to expiring.",
    subject: "Your gallery “{{gallery_name}}” expires on {{expiry_date}}",
    body: `Hi there,

A quick heads-up: your gallery “{{gallery_name}}” will expire on {{expiry_date}}. After that it will no longer be available online.

Download your favorites before then: {{gallery_link}}

{{business_name}}`,
    tokens: ["{{gallery_name}}", "{{expiry_date}}", "{{gallery_link}}", "{{business_name}}"],
  },
  // Complaint fix 1: automatic sales emails after delivery (src/lib/sales-emails.ts).
  {
    key: "GALLERY_SALES_1",
    name: "Sales email 1: favorites nudge",
    description: "Sent 3 days after a gallery is published, when its sales emails are on.",
    subject: "Have you picked your favorites from {{gallery_name}}?",
    body: `Hi there,

Your photos from {{gallery_name}} have been up for a few days. Tap the heart on the ones you love most, so they are easy to find when you want prints or an album.

Open your gallery: {{gallery_link}}

{{business_name}}`,
    tokens: ["{{gallery_name}}", "{{gallery_link}}", "{{business_name}}"],
  },
  {
    key: "GALLERY_SALES_2",
    name: "Sales email 2: print offer",
    description: "Sent 10 days after a gallery is published, only when the gallery's store is on.",
    subject: "Bring your {{gallery_name}} photos home",
    body: `Hi there,

Your favorite photos from {{gallery_name}} look even better on the wall. You can order prints and products right from your gallery, and they are made by a professional lab and sent to your door.

Shop your photos: {{store_link}}

{{business_name}}`,
    tokens: ["{{gallery_name}}", "{{store_link}}", "{{business_name}}"],
  },
  {
    key: "GALLERY_SALES_3",
    name: "Sales email 3: last chance",
    description: "Sent 5 days before a gallery expires, or 25 days after publishing when it never expires.",
    subject: "Last chance to save and order from {{gallery_name}}",
    body: `Hi there,

This is a friendly last reminder about {{gallery_name}}. If there are photos you want to download or order as prints, now is a good time.{{open_until}}

Open your gallery: {{gallery_link}}

{{business_name}}`,
    tokens: ["{{gallery_name}}", "{{gallery_link}}", "{{open_until}}", "{{business_name}}"],
  },
  {
    key: "BOOKING_REMINDER",
    name: "Upcoming session reminder",
    description: "Sent ahead of a confirmed session.",
    subject: "See you soon, {{session_type}} on {{session_date}}",
    body: `Hi {{client_name}},

We're looking forward to your {{session_type}} on {{session_date}}.

Location: {{session_location}}

If you need to reschedule, let us know as early as you can.

{{business_name}}`,
    tokens: ["{{client_name}}", "{{session_type}}", "{{session_date}}", "{{session_location}}", "{{business_name}}"],
  },
  // Phase 5B presets
  {
    key: "QUOTE_REMINDER",
    name: "Quote awaiting acceptance",
    description: "Sent by the quote-not-accepted automation while a quote is still open.",
    subject: "Your quote {{quote_number}} from {{business_name}}",
    body: `Hi {{client_name}},

Just checking in on quote {{quote_number}} ({{quote_amount}}). You can review the options and accept it here:

{{quote_link}}

Happy to answer any questions.
{{business_name}}`,
    tokens: ["{{client_name}}", "{{quote_number}}", "{{quote_amount}}", "{{quote_link}}", "{{business_name}}"],
  },
  {
    key: "QUESTIONNAIRE_REMINDER",
    name: "Questionnaire reminder",
    description: "Sent by the questionnaire-incomplete automation when a sent questionnaire has not been completed.",
    subject: "A quick reminder: {{questionnaire_name}}",
    body: `Hi {{client_name}},

We're still waiting on your answers to "{{questionnaire_name}}". It only takes a few minutes:

{{questionnaire_link}}

Thank you!
{{business_name}}`,
    tokens: ["{{client_name}}", "{{questionnaire_name}}", "{{questionnaire_link}}", "{{business_name}}"],
  },
  {
    key: "QUESTIONNAIRE_REQUEST",
    name: "Questionnaire or feedback request",
    description: "Sent when you send a questionnaire, and automatically after delivery for the feedback questionnaire.",
    subject: "{{questionnaire_name}} from {{business_name}}",
    body: `Hi {{client_name}},

We'd love a few minutes of your time for "{{questionnaire_name}}":

{{questionnaire_link}}

Thank you so much.
{{business_name}}`,
    tokens: ["{{client_name}}", "{{questionnaire_name}}", "{{questionnaire_link}}", "{{business_name}}"],
  },
  {
    key: "BOOKING_COMPLETE",
    name: "Finish your booking",
    description: "Sent when you create a booking for a client who still needs to complete their steps.",
    subject: "Please confirm your {{session_type}} on {{session_date}}",
    body: `Hi {{client_name}},

We've reserved {{session_type}} on {{session_date}} for you. To confirm it, please complete the remaining steps here:

{{booking_link}}

{{business_name}}`,
    tokens: ["{{client_name}}", "{{session_type}}", "{{session_date}}", "{{booking_link}}", "{{business_name}}"],
  },
  // GLE-192: Booking confirmation emails
  {
    key: "BOOKING_CONFIRMATION",
    name: "Booking confirmed",
    description: "Sent when a session is booked and confirmed.",
    subject: "Booking confirmed: {{session_type}} on {{session_date}}",
    body: `Hi {{client_name}},

Your booking is confirmed.

Session: {{session_type}}
When: {{session_date}}
Where: {{session_location}}
Total: {{session_price}}
Paid at booking: {{retainer}}

Manage your booking: {{booking_link}}

We're looking forward to seeing you.

{{business_name}}`,
    tokens: ["{{client_name}}", "{{session_type}}", "{{session_date}}", "{{session_location}}", "{{session_price}}", "{{retainer}}", "{{booking_link}}", "{{business_name}}"],
  },
  {
    key: "BOOKING_WAITLIST",
    name: "Added to waitlist",
    description: "Sent when a client is added to the waitlist for a session.",
    subject: "You're on the waitlist: {{session_type}}",
    body: `Hi {{client_name}},

You're on the waitlist for {{session_type}} on {{session_date}}. We'll contact you as soon as a spot opens up.

{{business_name}}`,
    tokens: ["{{client_name}}", "{{session_type}}", "{{session_date}}", "{{business_name}}"],
  },
  {
    key: "BOOKING_REQUEST_RECEIVED",
    name: "Booking request received",
    description: "Sent when a booking request requires manual approval.",
    subject: "Booking request received: {{session_type}} on {{session_date}}",
    body: `Hi {{client_name}},

Thanks for your request for {{session_type}} on {{session_date}}. We review every booking personally and will email you as soon as it is approved, with the next steps.

{{business_name}}`,
    tokens: ["{{client_name}}", "{{session_type}}", "{{session_date}}", "{{business_name}}"],
  },
  // GLE-194: Gallery automation templates
  {
    key: "GALLERY_READY",
    name: "Gallery ready notification",
    description: "Sent when a gallery is delivered to the client.",
    subject: "Your gallery {{gallery_name}} is ready",
    body: `Hi {{client_name}},

Your photos are ready to view, favorite, and download here: {{gallery_link}}

Thank you for choosing {{business_name}}.`,
    tokens: ["{{client_name}}", "{{gallery_name}}", "{{gallery_link}}", "{{business_name}}"],
  },
  {
    key: "THANK_YOU",
    name: "Thank you and review request",
    description: "Sent after gallery delivery to thank the client and request a review.",
    subject: "Thank you from {{business_name}}",
    body: `Hi {{client_name}},

I hope you are loving your photos from {{gallery_name}}. If you have a minute, a short review means the world to a small studio. Just reply to this email with a few words.

{{business_name}}`,
    tokens: ["{{client_name}}", "{{gallery_name}}", "{{business_name}}"],
  },
  {
    key: "PRINT_OFFER",
    name: "Prints and albums offer",
    description: "Sent after gallery delivery to offer print products.",
    subject: "Prints and albums from {{gallery_name}}",
    body: `Hi {{client_name}},

Your favorite images deserve to be printed. You can order prints, canvases, and albums straight from your gallery: {{gallery_link}}

{{business_name}}`,
    tokens: ["{{client_name}}", "{{gallery_name}}", "{{gallery_link}}", "{{business_name}}"],
  },
  {
    key: "INVOICE_SENT",
    name: "Invoice sent notification",
    description: "Sent when an invoice is sent to a client.",
    subject: "Invoice {{invoice_number}} from {{business_name}}",
    body: `Hi {{client_name}},

Invoice {{invoice_number}}{{invoice_title}} for {{invoice_amount}} is ready. You can view and pay it securely here:

{{payment_link}}
{{due_date}}
Thank you!
{{business_name}}`,
    tokens: ["{{client_name}}", "{{invoice_number}}", "{{invoice_title}}", "{{invoice_amount}}", "{{payment_link}}", "{{due_date}}", "{{business_name}}"],
  },
  {
    key: "INVOICE_RECEIPT",
    name: "Invoice payment receipt",
    description: "Sent to the client each time a payment on an invoice goes through, with the tax shown.",
    subject: "Receipt for your payment on invoice {{invoice_number}}",
    body: `Hi {{client_name}},

Thank you. We received {{amount_paid}} on {{paid_date}} ({{payment_label}}, paid by {{payment_method}}).

Invoice {{invoice_number}}
{{money_summary}}

{{balance_left}}

View or print your receipt: {{receipt_link}}

{{business_name}}
{{business_details}}`,
    tokens: ["{{client_name}}", "{{invoice_number}}", "{{amount_paid}}", "{{paid_date}}", "{{payment_label}}", "{{payment_method}}", "{{money_summary}}", "{{balance_left}}", "{{receipt_link}}", "{{business_details}}", "{{business_name}}"],
  },
];

// Run 3 wave A (GLE-211): the rest of the Client Gallery email template set,
// editable from Client Gallery > Settings > Email Templates.
DEFAULT_TEMPLATES.push(
  {
    key: "GALLERY_EXPIRED",
    name: "Collection expiration",
    description: "For the day a collection expires.",
    subject: "Your gallery “{{gallery_name}}” has expired",
    body: `Hi {{client_name}},

Your gallery “{{gallery_name}}” has now expired and is no longer available online. Reply to this email if you need more time.

{{business_name}}`,
    tokens: ["{{client_name}}", "{{gallery_name}}", "{{business_name}}"],
  },
  {
    key: "GALLERY_NEW_COMMENT",
    name: "New comment",
    description: "For when a guest comments on a photo.",
    subject: "New comment on {{gallery_name}}",
    body: `A guest left a new comment on a photo in {{gallery_name}}.

View it here: {{gallery_link}}`,
    tokens: ["{{gallery_name}}", "{{gallery_link}}", "{{business_name}}"],
  },
  {
    key: "GALLERY_NEW_FAVORITE",
    name: "New favorite",
    description: "For when a guest favorites photos.",
    subject: "New favorites in {{gallery_name}}",
    body: `A guest added favorites in {{gallery_name}}.

View them here: {{gallery_link}}`,
    tokens: ["{{gallery_name}}", "{{gallery_link}}", "{{business_name}}"],
  },
  {
    key: "GALLERY_NEW_ORDER",
    name: "New order",
    description: "For when a guest places a store order from a collection.",
    subject: "New order from {{gallery_name}}",
    body: `A new order was placed from {{gallery_name}}.

Open your store orders to review it.`,
    tokens: ["{{gallery_name}}", "{{gallery_link}}", "{{business_name}}"],
  },
  {
    key: "GALLERY_NEW_DOWNLOAD",
    name: "New download",
    description: "For when a guest downloads photos.",
    subject: "New download from {{gallery_name}}",
    body: `A guest downloaded photos from {{gallery_name}}.

View the activity here: {{gallery_link}}`,
    tokens: ["{{gallery_name}}", "{{gallery_link}}", "{{business_name}}"],
  },
  {
    key: "GALLERY_NEW_REGISTRATION",
    name: "New registration",
    description: "For when a guest registers their email to view a collection.",
    subject: "New registration on {{gallery_name}}",
    body: `A guest registered their email to view {{gallery_name}}.

View the activity here: {{gallery_link}}`,
    tokens: ["{{gallery_name}}", "{{gallery_link}}", "{{business_name}}"],
  }
);

/** Client Gallery > Settings > Email Templates. */
export const GALLERY_EMAIL_TEMPLATE_ROWS: { key: string; label: string }[] = [
  { key: "GALLERY_READY", label: "Collection Published" },
  { key: "GALLERY_EXPIRY", label: "Collection Expiration Reminder" },
  { key: "GALLERY_EXPIRED", label: "Collection Expiration" },
  { key: "GALLERY_SALES_1", label: "Sales Email 1: Favorites Nudge" },
  { key: "GALLERY_SALES_2", label: "Sales Email 2: Print Offer" },
  { key: "GALLERY_SALES_3", label: "Sales Email 3: Last Chance" },
  { key: "GALLERY_NEW_COMMENT", label: "New Comment" },
  { key: "GALLERY_NEW_FAVORITE", label: "New Favorite" },
  { key: "GALLERY_NEW_ORDER", label: "New Order" },
  { key: "GALLERY_NEW_DOWNLOAD", label: "New Download" },
  { key: "GALLERY_NEW_REGISTRATION", label: "New Registration" },
];

export function defaultTemplate(key: string): EmailTemplateDef | undefined {
  return DEFAULT_TEMPLATES.find((t) => t.key === key);
}

/** Effective template for a user: their custom edit if any, else the default. */
export async function getTemplate(userId: string, key: string): Promise<{ subject: string; body: string }> {
  const custom = await db.emailTemplate.findUnique({ where: { userId_key: { userId, key } } });
  if (custom) return { subject: custom.subject, body: custom.body };
  const def = defaultTemplate(key);
  return { subject: def?.subject ?? "", body: def?.body ?? "" };
}

export async function renderTemplate(
  userId: string,
  key: string,
  ctx: SmartFieldContext
): Promise<{ subject: string; body: string }> {
  const t = await getTemplate(userId, key);
  return {
    subject: renderSmartFields(t.subject, ctx),
    body: renderSmartFields(t.body, ctx),
  };
}
