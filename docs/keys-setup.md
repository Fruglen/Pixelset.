# Keys and accounts for the store and account features

Everything here is optional. Without a key the feature shows a clear "not
connected yet" state and never pretends to work. Add keys as environment
variables on the server. Use test or sandbox keys first.

## Print labs

Without a lab key the store says "Lab not connected yet". Orders are still
taken and paid; they wait in Store, Orders for you to fulfil yourself.

### WHCC (United States and Canada)

1. Open an account with WHCC and ask for Order Submit API access.
2. Set `WHCC_API_KEY` to the API key WHCC gives you.
3. Set `WHCC_ENV=test` while trying it out. Test orders are not printed. Change
   to `live` when ready.
4. In the WHCC developer area, add a webhook to
   `https://YOUR-APP/api/store/lab-webhook/whcc` and put its signing secret in
   `WHCC_WEBHOOK_SECRET`. This is how shipped and tracking updates arrive.
5. Colour correction: the current WHCC order API does not document a
   per-order colour correction switch. Pixora sends the choice as an order
   attribute and also writes it on the order notes. Confirm the right attribute
   with WHCC before relying on it.

### Prodigi (rest of the world)

1. Open a Prodigi account and copy the API key.
2. Set `PRODIGI_API_KEY`, and `PRODIGI_ENV=sandbox` to begin with.
3. Set `LAB_WEBHOOK_SECRET` to any long random text and add the callback
   `https://YOUR-APP/api/store/lab-webhook/prodigi?key=THAT-TEXT` in Prodigi.
4. The WHCC and Prodigi adapters were written from the labs' public API
   descriptions and have only been run against a local stand-in. Place a sandbox order and check it before
   going live.

### Any other lab

In Store, Settings, under the print lab section, choose the emailed order
sheet and enter the lab's email address. Pixora emails a print-ready order sheet with file links after
payment. Labs with their own API can use `LAB_API_KEY` plus the lab's order
address in Store settings.

### Timed job

Set `CRON_SECRET` and have a scheduler call `GET /api/cron/store` every 15
minutes with the header `Authorization: Bearer <CRON_SECRET>`. It releases
orders whose review time is over and refreshes lab status.

The same secret runs the other timed jobs. On Render, add one Cron Job per
line below (schedule `*/15 * * * *`), each running
`curl -fsS -H "Authorization: Bearer $CRON_SECRET" https://<your-site>/api/cron/<name>`:

- `store`: print orders and lab status
- `gallery`: gallery expiry reminders
- `studio`: booking reminders and waitlist offers
- `editor`: Photo Editor scheduled deliveries (publishes edited photos at the
  chosen time and emails the client when a notify address was given). Without
  it, due deliveries still go out the next time you open the editor.

## Sales tax by address (Stripe Tax)

1. Turn on Stripe Tax in the Stripe dashboard and add your tax registrations.
2. Set `STRIPE_TAX_ENABLED=1`. It uses the existing `STRIPE_SECRET_KEY`.
3. In Store, Taxes choose "Work it out for me". Without the key the page says
   automatic tax is not connected and your own flat rate is used.

## Commission on the free plan

Commission is taken automatically only on card payments made through a
connected Stripe account (`STRIPE_PLATFORM_CLIENT_ID`, see
docs/payments-setup.md). Orders paid another way show the commission as owed.

## Sign in with Apple

Needs a paid Apple Developer account.

1. Certificates, Identifiers and Profiles: create an App ID with "Sign in with
   Apple" switched on.
2. Create a Services ID (for example `com.yourstudio.pixora.web`). This is
   `APPLE_CLIENT_ID`. Under its Sign in with Apple settings add your domain and
   the return URL `https://YOUR-APP/api/auth/apple/callback`.
3. Keys: create a key with "Sign in with Apple". Download the `.p8` file once.
   The key's id is `APPLE_KEY_ID`; the file's contents are `APPLE_PRIVATE_KEY`
   (paste it whole; line breaks may be written as `\n`).
4. `APPLE_TEAM_ID` is the ten character id in the top right of the developer
   site.
5. Optional: `APPLE_REDIRECT_URI` if the return URL differs from
   `NEXT_PUBLIC_APP_URL` + `/api/auth/apple/callback`.

Apple only works over https, so it cannot be tried on a plain local address.
Until all four values are set the Apple button is hidden.

## Referral credit

The $20 credits are added to each person's Stripe customer balance, so they
need `STRIPE_SECRET_KEY`. Without it the referral is still recorded and the
credit is shown as waiting.

## Privacy page

`/legal/privacy` is written in plain words and lists the services in use. Have
it reviewed by someone qualified before launch. Set `PRIVACY_CONTACT_EMAIL` to
the address privacy questions should go to.

## One-click domains and buying a domain (Entri)

Connecting a domain by copy and paste always works, with tailored steps in
Settings, Integrations. With Entri switched on, the website and gallery domain
screens also show "Connect automatically" (Entri signs in to the domain company
with the photographer and adds the records) and "Buy a new domain" (the
photographer buys and pays the registrar inside the Entri window; the records
are set in the same step).

1. Make an account at entri.com and create an application.
2. Allow the live Pixora address as a domain in the Entri dashboard.
3. Set `ENTRI_APPLICATION_ID` and `ENTRI_SECRET` on the server.

Pixora's own DNS check still decides when a domain shows as Connected.
`ENTRI_API_URL` is only for tests.
