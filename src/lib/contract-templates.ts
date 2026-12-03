// GLE-190: Starter contract library of professional photography contracts.
// Run 3 wave D: General Photography Contract + Print Release added to match
// Pixieset's Studio Templates > Contracts starters.
// Each uses smart field tokens rendered by renderSmartFields() from studio.ts.

export interface StarterContractTemplate {
  id: string;
  name: string;
  description: string;
  body: string;
}

export const STARTER_CONTRACT_TEMPLATES: StarterContractTemplate[] = [
  {
    id: "general",
    name: "General Photography Contract",
    description: "General-purpose photography services agreement for any session type.",
    body: `GENERAL PHOTOGRAPHY CONTRACT

This Agreement is entered into on {{today}} between:

PHOTOGRAPHER: {{business_name}}
CLIENT: {{client_name}}
Email: {{client_email}}
Phone: {{client_phone}}

1. SESSION DETAILS

Session Type: {{session_type}}
Session Date: {{session_date}}
Location: {{session_location}}
Investment: {{session_price}}
Retainer Due at Booking: {{retainer}}

2. SERVICES PROVIDED

The Photographer agrees to provide photography services for the session described above. Services include planning communication before the session, photography for the agreed duration, professional editing of selected images, and delivery of the final images through a private online gallery.

The Photographer will use professional judgment in posing, composition, lighting, and image selection. The style of editing will be consistent with the Photographer's published portfolio.

3. PAYMENT TERMS

A non-refundable retainer of {{retainer}} is due upon signing this agreement to reserve the session date. The remaining balance of the session fee is due on or before the session date, unless otherwise agreed in writing.

Accepted payment methods: Zelle, Cash App, Venmo, check, or cash. Payment details will be provided upon request.

Images will not be delivered until the full balance has been paid.

4. CANCELLATION & RESCHEDULING

Client Cancellation: The retainer is non-refundable. Cancellations made less than 7 days before the session forfeit the full session fee.

Rescheduling: The Client may reschedule once at no charge with at least 7 days' notice, subject to Photographer availability. Sessions affected by unsafe weather may be rescheduled at no charge.

Photographer Cancellation: If the Photographer must cancel due to illness, emergency, or circumstances beyond their control, the Client may reschedule or receive a full refund of all payments made.

5. IMAGE DELIVERY

Edited images will be delivered via online gallery within 2-4 weeks of the session date. The Photographer selects and edits the images that best represent the session. Unedited or raw files are not included.

6. COPYRIGHT & USAGE

The Photographer retains the copyright to all images created under this agreement. The Client receives a personal use license to print, share, and display the delivered images for personal, non-commercial purposes. Commercial use, resale, or editing beyond cropping requires written permission from the Photographer.

The Photographer may use images from the session for portfolio, website, social media, and marketing purposes unless the Client requests otherwise in writing before the session.

7. LIMITATION OF LIABILITY

In the unlikely event that images are lost, damaged, or not delivered due to equipment failure or circumstances beyond the Photographer's control, the Photographer's liability is limited to a full refund of payments received.

8. AGREEMENT

This agreement is the entire understanding between the parties. Any changes must be made in writing and agreed by both parties.


_________________________________          ______________
{{client_name}} (Client)                   Date


_________________________________          ______________
{{photographer_name}} (Photographer)       Date`,
  },
  {
    id: "wedding",
    name: "Wedding Photography Agreement",
    description: "Comprehensive wedding coverage contract with timeline, deliverables, and cancellation terms.",
    body: `WEDDING PHOTOGRAPHY AGREEMENT

This Agreement is entered into on {{today}} between:

PHOTOGRAPHER: {{business_name}}
CLIENT: {{client_name}}
Email: {{client_email}}
Phone: {{client_phone}}

1. EVENT DETAILS

Session Type: {{session_type}}
Event Date: {{session_date}}
Location: {{session_location}}
Investment: {{session_price}}
Retainer Due at Booking: {{retainer}}

2. SERVICES PROVIDED

The Photographer agrees to provide wedding photography services as described in the session type selected. Services include professional digital images delivered via online gallery within 6-8 weeks of the event date, unless otherwise specified.

Coverage will begin at the agreed start time and continue for the duration specified in the session package. The Photographer will use professional judgment to capture key moments including preparation, ceremony, formal portraits, and reception highlights.

3. PAYMENT TERMS

A non-refundable retainer of {{retainer}} is due upon signing this agreement to secure the date. The remaining balance is due 14 days prior to the event date.

Accepted payment methods: Zelle, Cash App, Venmo, check, or cash. Payment details will be provided upon request.

Late payments may result in postponement of services or delivery until payment is received in full.

4. CANCELLATION & RESCHEDULING

Client Cancellation: The retainer is non-refundable. Cancellations made more than 90 days before the event date forfeit only the retainer. Cancellations within 90 days of the event date forfeit 50% of the total contract value. Cancellations within 30 days forfeit the full contract amount.

Rescheduling: The Client may reschedule once at no additional charge if requested more than 60 days before the original date, subject to Photographer availability. Rescheduling within 60 days may incur a rebooking fee.

Photographer Cancellation: In the unlikely event the Photographer must cancel, all payments will be refunded in full. The Photographer will make reasonable efforts to secure a qualified replacement.

5. IMAGE DELIVERY & USAGE

The Photographer will deliver a curated selection of edited digital images. The exact number varies based on event length, timeline, and moments captured.

The Client receives a personal use license for the delivered images, including printing, sharing on social media, and personal display. Commercial use requires separate written permission.

The Photographer retains copyright and may use images for portfolio, marketing, social media, and promotional purposes unless a separate privacy agreement is signed.

6. COOPERATION & TIMELINE

The Client agrees to provide a detailed timeline at least 14 days before the event. The Photographer is not responsible for missed moments due to timeline delays, uncooperative participants, or events outside their control.

Formal portrait time should be allocated in the timeline. The Photographer recommends a minimum of 30 minutes for couple portraits and 20 minutes for family formals.

7. LIABILITY

The Photographer's liability is limited to the total amount paid under this agreement. The Photographer is not liable for circumstances beyond their control including but not limited to: venue restrictions, weather, equipment failure, illness, or accidents.

The Client is responsible for obtaining necessary permits or permissions from the venue for photography.

8. AGREEMENT

By signing below, both parties agree to the terms outlined in this agreement.


_________________________________          ______________
{{client_name}} (Client)                   Date


_________________________________          ______________
{{photographer_name}} (Photographer)       Date`,
  },
  {
    id: "portrait",
    name: "Portrait Session Agreement",
    description: "Standard portrait session contract for individuals, couples, and families.",
    body: `PORTRAIT SESSION AGREEMENT

This Agreement is entered into on {{today}} between:

PHOTOGRAPHER: {{business_name}}
CLIENT: {{client_name}}
Email: {{client_email}}
Phone: {{client_phone}}

1. SESSION DETAILS

Session Type: {{session_type}}
Session Date: {{session_date}}
Location: {{session_location}}
Investment: {{session_price}}
Retainer Due at Booking: {{retainer}}

2. SERVICES PROVIDED

The Photographer agrees to provide portrait photography services as described. The session includes professional direction and posing guidance, with edited digital images delivered via online gallery within 2-3 weeks of the session date.

The Photographer will use professional judgment to capture a variety of poses, expressions, and compositions during the allotted session time.

3. PAYMENT TERMS

A non-refundable session fee of {{retainer}} is due upon booking to secure the date and time. Any remaining balance is due on or before the session date.

Accepted payment methods: Zelle, Cash App, Venmo, check, or cash.

4. CANCELLATION & RESCHEDULING

Client Cancellation: The session fee is non-refundable. Cancellations made less than 48 hours before the session forfeit the full session fee.

Rescheduling: Sessions may be rescheduled once with at least 48 hours notice, subject to Photographer availability. No-shows forfeit the session fee.

Weather: Outdoor sessions may be rescheduled due to inclement weather at no additional charge. The Photographer will communicate with the Client regarding weather-related changes.

5. IMAGE DELIVERY & USAGE

The Client receives a personal use license for delivered images, including printing, social media sharing, and personal display. Commercial use requires separate written permission.

The Photographer retains copyright and may use images for portfolio and marketing purposes.

6. MINORS

For sessions involving minors, the signing Client confirms they are the parent or legal guardian with authority to consent to photography services and image usage on behalf of the minor(s).

7. AGREEMENT

By signing below, both parties agree to the terms of this agreement.


_________________________________          ______________
{{client_name}} (Client)                   Date


_________________________________          ______________
{{photographer_name}} (Photographer)       Date`,
  },
  {
    id: "event",
    name: "Event Photography Agreement",
    description: "Contract for corporate events, parties, and special occasions.",
    body: `EVENT PHOTOGRAPHY AGREEMENT

This Agreement is entered into on {{today}} between:

PHOTOGRAPHER: {{business_name}}
CLIENT: {{client_name}}
Email: {{client_email}}
Phone: {{client_phone}}

1. EVENT DETAILS

Event Type: {{session_type}}
Event Date: {{session_date}}
Location: {{session_location}}
Investment: {{session_price}}
Retainer Due at Booking: {{retainer}}

2. SERVICES PROVIDED

The Photographer agrees to provide event photography services for the duration specified in the booking. Services include candid and posed photography capturing key moments, speakers, activities, and attendees as appropriate for the event type.

Edited digital images will be delivered via online gallery within 2-4 weeks of the event date.

3. PAYMENT TERMS

A non-refundable retainer of {{retainer}} is due upon signing to secure the date. The remaining balance is due 7 days prior to the event.

Accepted payment methods: Zelle, Cash App, Venmo, check, or cash.

For events requiring extended hours beyond the original booking, additional coverage may be arranged at an agreed hourly rate, payable at the conclusion of the event.

4. CANCELLATION POLICY

Client Cancellation: The retainer is non-refundable. Cancellations within 14 days of the event forfeit 50% of the total. Cancellations within 7 days forfeit the full amount.

Rescheduling: Events may be rescheduled once with at least 14 days notice, subject to availability.

5. EVENT ACCESS & COORDINATION

The Client agrees to provide the Photographer with reasonable access to all areas necessary for photography, a designated point of contact during the event, and any relevant schedule or run of show at least 7 days in advance.

The Photographer will coordinate with other vendors and event staff professionally to minimize disruption.

6. IMAGE DELIVERY & USAGE

The Client receives rights to use delivered images for internal communications, marketing, social media, and press purposes related to the event and their organization.

The Photographer retains copyright and may use images for portfolio purposes. The Client may request specific images be excluded from public portfolio use.

7. LIABILITY

The Photographer's liability is limited to the total amount paid. The Photographer is not responsible for missed moments due to event schedule changes, restricted access, or circumstances beyond their control.

8. AGREEMENT

By signing below, both parties agree to the terms outlined in this agreement.


_________________________________          ______________
{{client_name}} (Client)                   Date


_________________________________          ______________
{{photographer_name}} (Photographer)       Date`,
  },
  {
    id: "commercial",
    name: "Commercial Photography Agreement",
    description: "Contract for brand photography, product shots, and commercial licensing.",
    body: `COMMERCIAL PHOTOGRAPHY AGREEMENT

This Agreement is entered into on {{today}} between:

PHOTOGRAPHER: {{business_name}} ("Photographer")
CLIENT: {{client_name}} ("Client")
Email: {{client_email}}
Phone: {{client_phone}}

1. PROJECT DETAILS

Project Type: {{session_type}}
Shoot Date: {{session_date}}
Location: {{session_location}}
Investment: {{session_price}}
Deposit Due at Booking: {{retainer}}

2. SCOPE OF WORK

The Photographer agrees to provide commercial photography services as outlined in the project brief and session type. This includes pre-production planning, photography on the specified date(s), professional editing, and delivery of final images.

Deliverables will be specified in writing prior to the shoot and may include: product photography, brand imagery, lifestyle content, headshots, or other commercial content as agreed.

3. PAYMENT TERMS

A non-refundable deposit of {{retainer}} is due upon signing to secure the production date. The remaining balance is due upon delivery of final images, or as specified in a custom payment schedule for larger projects.

Accepted payment methods: Zelle, Cash App, Venmo, wire transfer, check, or cash.

4. LICENSING & USAGE RIGHTS

Upon full payment, the Client receives a commercial license for the delivered images. Unless otherwise specified in writing, this license includes:

- Digital and print marketing materials
- Website and social media use
- Advertising (digital and print)
- Product packaging
- Internal communications

This license is non-exclusive. The Photographer retains copyright ownership and may use images for portfolio, awards, and self-promotion unless a separate exclusivity agreement is signed.

Usage beyond the scope above, including resale, sublicensing, or syndication, requires additional licensing fees.

5. CREATIVE DIRECTION

The Client is responsible for providing creative direction, mood boards, shot lists, and any required products, props, or styling by the agreed deadline prior to the shoot.

The Photographer will provide professional guidance and recommendations but the Client approves final creative direction.

6. REVISIONS & RETOUCHING

The quoted investment includes standard color correction and editing. The number of fully retouched images is specified in the project scope.

Additional retouching or revisions beyond the included scope may be quoted separately.

7. CANCELLATION & POSTPONEMENT

Client Cancellation: The deposit is non-refundable. Cancellation within 7 days of the shoot date incurs 50% of the remaining balance. Cancellation within 48 hours incurs the full project fee.

Postponement: Projects may be rescheduled with at least 7 days notice, subject to availability. Multiple postponements may require a new deposit.

8. RELEASES & PERMISSIONS

The Client is responsible for securing necessary model releases for any individuals appearing in the images, as well as property releases and location permits as required.

9. LIABILITY & INDEMNIFICATION

The Photographer's liability is limited to the total project fee. The Client indemnifies the Photographer against claims arising from unauthorized use of images, failure to obtain proper releases, or misrepresentation of product claims in images.

10. AGREEMENT

By signing below, both parties agree to the terms outlined in this agreement.


_________________________________          ______________
{{client_name}} (Client)                   Date


_________________________________          ______________
{{photographer_name}} (Photographer)       Date`,
  },
  {
    id: "mini",
    name: "Mini Session Agreement",
    description: "Quick contract for limited-time mini sessions and seasonal events.",
    body: `MINI SESSION AGREEMENT

This Agreement is entered into on {{today}} between:

PHOTOGRAPHER: {{business_name}}
CLIENT: {{client_name}}
Email: {{client_email}}
Phone: {{client_phone}}

1. SESSION DETAILS

Session Type: {{session_type}}
Session Date & Time: {{session_date}}
Location: {{session_location}}
Investment: {{session_price}}
Payment Due: {{retainer}}

2. WHAT'S INCLUDED

Mini sessions are brief, focused photography sessions designed to deliver beautiful images in a shorter time frame. Your session includes:

- Photography during the allotted time slot (typically 15-20 minutes)
- Professional editing of delivered images
- Online gallery for viewing and downloading

The number of edited images varies by session type and is specified in your booking confirmation.

3. PAYMENT

Full payment of {{session_price}} is due at the time of booking to secure your time slot. Payment is non-refundable.

Accepted payment methods: Zelle, Cash App, Venmo, or cash.

4. ARRIVAL & TIMING

Please arrive 5-10 minutes before your scheduled time slot. Sessions begin and end promptly to accommodate all scheduled clients.

Late arrivals will result in shortened session time. No-shows forfeit the session fee.

5. RESCHEDULING

Mini session time slots may be transferred to another date if the same mini session event is offered, subject to availability. Requests must be made at least 48 hours in advance.

If the Photographer must cancel due to weather or emergency, a full refund or rescheduled slot will be offered.

6. IMAGE DELIVERY

Your gallery will be available for viewing and download within 2-3 weeks of your session date. You will receive an email notification when your gallery is ready.

7. IMAGE USAGE

You receive a personal use license for your images. The Photographer may use images for portfolio and marketing purposes.

8. AGREEMENT

By booking this session, you agree to the terms above.


_________________________________          ______________
{{client_name}} (Client)                   Date


_________________________________          ______________
{{photographer_name}} (Photographer)       Date`,
  },
  {
    id: "print-release",
    name: "Print Release",
    description: "Grants the client personal printing rights for the delivered images.",
    body: `PRINT RELEASE

Date: {{today}}

PHOTOGRAPHER: {{business_name}}
CLIENT: {{client_name}}
Email: {{client_email}}

Session Type: {{session_type}}
Session Date: {{session_date}}

1. GRANT OF PRINT RIGHTS

{{business_name}} ("Photographer") grants {{client_name}} ("Client") a non-exclusive, non-transferable personal license to print the digital images delivered from the session listed above.

The Client may reproduce the images at any professional print lab, retail store, or home printer, in any size, for personal use. This release may be presented to any print provider as proof of permission to print.

2. PERMITTED USE

The Client may:
- Print the images for personal display and gifts to family and friends
- Share the images on personal social media accounts, with credit to the Photographer where possible
- Keep personal digital copies of the images

3. RESTRICTIONS

The Client may not:
- Sell, license, or otherwise use the images for commercial purposes
- Enter the images in contests or submit them for publication
- Alter the images beyond cropping or resizing for printing, including applying filters or editing
- Claim authorship of the images

4. COPYRIGHT

The Photographer retains full copyright to all images. This release grants printing rights only and does not transfer ownership of the images.

5. PRINT QUALITY

The Photographer is not responsible for the color accuracy or quality of prints produced by third-party labs or printers.


_________________________________          ______________
{{photographer_name}} (Photographer)       Date`,
  },
];

/** Look up a starter template by id. */
export function getStarterTemplate(id: string): StarterContractTemplate | undefined {
  return STARTER_CONTRACT_TEMPLATES.find((t) => t.id === id);
}
