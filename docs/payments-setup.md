# Turning on payments in Pixora

Written for Glen. Everything in Pixora that takes money is built and waiting.
The only thing missing is your Stripe keys. This page tells you what to paste
and where. It takes about 15 minutes. Nothing here costs money.

Until the keys are in, Pixora shows **"Payments not connected yet"** on every
payment screen and never charges anyone or marks anything paid by itself.

## What you will see

| What is on the server | Badge in Studio > Settings > Payments |
|---|---|
| No Stripe key | Payments not connected yet |
| A test key (starts `sk_test_`) | Connected (test mode) |
| A live key (starts `sk_live_`) | Connected (live) |

Start with the **test** key. In test mode you pay with Stripe's pretend card
`4242 4242 4242 4242` (any future date, any 3 digits) and no real money moves.
Switch to the live key only when you are happy.

## Step 1. Get your Stripe keys

1. Sign in at dashboard.stripe.com (create the account if you do not have one).
2. Turn on **Test mode** (the switch at the top right).
3. Open **Developers > API keys**.
4. Copy the **Secret key** (starts `sk_test_`). Also copy the **Publishable key** (starts `pk_test_`).

## Step 2. Tell Stripe where Pixora is (the webhook)

A webhook is how Stripe tells Pixora "this payment went through".

1. In Stripe open **Developers > Webhooks > Add endpoint**.
2. Endpoint address: `https://YOUR-PIXORA-ADDRESS/api/stripe/webhook`
3. Choose these events:
   - `checkout.session.completed`
   - `checkout.session.expired`
   - `payment_intent.succeeded`
   - `payment_intent.payment_failed`
   - `charge.refunded`
   - `charge.dispute.created`
   - `customer.subscription.created`
   - `customer.subscription.updated`
   - `customer.subscription.deleted`
   - `invoice.paid`
   - `invoice.payment_failed`
4. Save. On the endpoint's page press **Reveal** under "Signing secret" and copy it (starts `whsec_`).

## Step 3. Paste them into Render

In Render open the Pixora service, then **Environment**, and add:

| Name | What to paste | Needed? |
|---|---|---|
| `STRIPE_SECRET_KEY` | the secret key from step 1 | Yes |
| `STRIPE_WEBHOOK_SECRET` | the signing secret from step 2 | Yes |
| `STRIPE_PUBLISHABLE_KEY` | the publishable key from step 1 | Not today. The phone app will need it for Tap to Pay. |
| `NEXT_PUBLIC_APP_URL` | your Pixora address, like `https://pixora.yourdomain.com` (no slash at the end) | Yes, so clients come back to the right place after paying |

Press **Save changes**. Render restarts the app by itself.

## Step 4. Switch payments on for your studio

1. In Pixora open **Studio > Settings > Payments**. The badge should say **Connected (test mode)**.
2. Under "Who takes your card payments" choose **Pixora Payments**.
3. For the print store open **Store > Settings** and make sure **Card payments** is on.

## Step 5. Try it

Do each of these once with the test card `4242 4242 4242 4242`:

- Buy a print or a download from a gallery store. The order should turn **Paid** and download links should arrive by themselves.
- Send yourself an invoice and pay it. Try a tip.
- Book a session that asks for a retainer.
- Make a payment link (Studio > Payments > Payment links), open its QR code on your phone and pay.
- In **Settings > Plan** subscribe to the Pixora plan, then cancel it.
- Refund one of the payments from the order or the transactions page.

## Going live

1. In Stripe switch **Test mode off** and finish Stripe's "activate your account" questions.
2. Copy the **live** secret key (`sk_live_`) and make a **live** webhook endpoint the same way as step 2 (it has its own `whsec_` secret).
3. Replace the two values in Render. The badge changes to **Connected (live)**. Real cards are now charged.

## Extras (all optional)

| Name | What it does |
|---|---|
| `PAYPAL_CLIENT_ID`, `PAYPAL_CLIENT_SECRET` | Lets clients pay with PayPal. Get them at developer.paypal.com > Apps & Credentials. Without them PayPal is simply not offered. |
| `PAYPAL_ENV` | `sandbox` (pretend money, the default) or `live`. |
| `STRIPE_PLATFORM_CLIENT_ID` | Stripe Connect client id (`ca_...`). Lets other photographers connect their own Stripe account with one click. Without it they paste their account id. |
| `STRIPE_CONNECT_WEBHOOK_SECRET` | Only with Stripe Connect: the signing secret of a second webhook endpoint (same address) set to listen to "Connected accounts". |
| `STRIPE_INSTANT_PAYOUTS` | Set to `1` to show the **Instant payout** button. Stripe charges a fee per instant payout and decides which accounts may use it. |
| `ALLOW_PLAN_SWITCH` | Leave empty. `1` lets a test server change plans without paying. |
| `STRIPE_API_BASE`, `STRIPE_CONNECT_BASE`, `PAYPAL_API_BASE` | For automated tests only. Leave empty on Render. |

## Things to know

- **Apple Pay and Google Pay** show up by themselves on Stripe's payment page when the client's phone supports them. Turn them on or off in Stripe under Settings > Payment methods.
- **Where the money goes.** With "Pixora Payments" every payment lands in *your* Stripe account (the one whose keys are on the server). A photographer who chooses "Your own Stripe account" is paid straight into their account.
- **Tap to Pay** needs the phone app, which is not built yet. Today you can show a **QR code** for any payment link and the client pays on their own phone. The server side for Tap to Pay (Stripe Terminal) is ready for the app.
- **1099-K tax forms** come from Stripe. Pixora shows their status on the Payouts page once Stripe has prepared them.
- **Plan price.** The Pixora plan is $10 a month (or 12 months paid yearly). Pixora creates the matching prices in Stripe by itself the first time someone subscribes.
- If a payment looks stuck, open Stripe > Developers > Webhooks and check that the endpoint shows green ticks.
