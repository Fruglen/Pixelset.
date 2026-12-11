// The part of Take a payment that talks to Stripe Terminal. It is only loaded
// (with require) when the native module is present, so Expo Go and the web
// never evaluate it.
//
// Flow, per the SDK's own types (lib/typescript/src/hooks/useStripeTerminal.d.ts):
// initialize -> discoverReaders({ discoveryMethod: "tapToPay" }) -> readers
// arrive in onUpdateDiscoveredReaders -> connectReader({ discoveryMethod:
// "tapToPay", reader, locationId }) -> Pixora makes the PaymentIntent
// (POST /api/v1/terminal/payment-intent) -> retrievePaymentIntent(clientSecret)
// -> collectPaymentMethod -> confirmPaymentIntent. Pixora marks the invoice or
// booking paid when Stripe's webhook confirms it.
import { useEffect, useRef, useState } from "react";
import { Platform, View } from "react-native";
import { requestNeededAndroidPermissions, useStripeTerminal, type Reader, type StripeError } from "@stripe/stripe-terminal-react-native";
import { color, font, space } from "../../theme";
import { Button, Eyebrow, Notice, T } from "../../ui";
import { money } from "../../lib/format";
import { api } from "../data";
import { confirm } from "../components";
import { amountChanged } from "./amounts";
import { terminalMode } from "./TapToPayProvider";

export const SUCCESS = "Payment taken — the invoice updates when Stripe confirms it";

type Step = "idle" | "starting" | "finding" | "connecting" | "preparing" | "tap" | "processing" | "done";

const STEP_TEXT: Record<Step, string> = {
  idle: "",
  starting: "Getting ready…",
  finding: "Turning on Tap to Pay…",
  connecting: "Connecting to Stripe…",
  preparing: "Preparing the payment…",
  tap: "Hold the card or phone near the top of this phone",
  processing: "Finishing the payment…",
  done: "",
};

const DISPLAY: Partial<Record<Reader.DisplayMessage, string>> = {
  retryCard: "Try the card again",
  tryAnotherCard: "Try another card",
  multipleContactlessCardsDetected: "More than one card is nearby. Hold just one",
  removeCard: "Remove the card",
  checkMobileDevice: "Ask your client to check their phone",
  cardRemovedTooEarly: "The card moved away too soon. Try again",
  tryAnotherReadMethod: "Try another card",
};

function plain(e: StripeError | Error | unknown): string {
  const err = e as Partial<StripeError> & { message?: string };
  const code = String(err?.code ?? "");
  if (code === "CANCELED" || code === "CANCELED_BY_READER") return "Payment cancelled. Nothing was charged.";
  if (/LOCATION|PERMISSION/i.test(code)) return "Tap to Pay needs this phone's location. Allow it for Pixora Studio in your phone's Settings, then try again.";
  if (/TAP_TO_PAY_UNSUPPORTED|UNSUPPORTED_OPERATING_SYSTEM|TAP_TO_PAY_DEVICE|NFC/i.test(code)) return "This phone can't take Tap to Pay payments. It needs a recent iPhone (XS or newer) or an Android phone with NFC.";
  if (/DECLINED/i.test(code)) return "The card was declined. Ask for another card. Nothing was charged.";
  if (/TIMEOUT|TIMED_OUT/i.test(code)) return "No card was read in time. Nothing was charged. Try again.";
  return err?.message || "The payment didn't go through. Nothing was charged.";
}

export function ChargePanel({
  target,
  totalCents,
  tipCents,
  merchantName,
  locationId,
  onDone,
}: {
  target: { invoiceId: string } | { bookingId: string };
  totalCents: number;
  tipCents: number;
  merchantName: string | null;
  locationId: string;
  onDone: () => void;
}) {
  const [step, setStep] = useState<Step>("idle");
  const [hint, setHint] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [charged, setCharged] = useState<number | null>(null);
  const readerWait = useRef<((readers: Reader.Type[]) => void) | null>(null);
  const collecting = useRef(false);

  const terminal = useStripeTerminal({
    onUpdateDiscoveredReaders: (readers) => readerWait.current?.(readers),
    onDidRequestReaderDisplayMessage: (m) => setHint(DISPLAY[m] ?? null),
  });
  const { initialize, discoverReaders, cancelDiscovering, connectReader, retrievePaymentIntent, collectPaymentMethod, confirmPaymentIntent, cancelCollectPaymentMethod } = terminal;

  // Leaving the screen mid-tap cancels the card read.
  useEffect(
    () => () => {
      if (collecting.current) cancelCollectPaymentMethod().catch(() => null);
    },
    [cancelCollectPaymentMethod]
  );

  async function ensureReader() {
    if (terminal.connectedReader) return;
    setStep("finding");
    const reader = await new Promise<Reader.Type>((resolve, reject) => {
      const timer = setTimeout(() => {
        readerWait.current = null;
        cancelDiscovering().catch(() => null);
        reject(new Error("Tap to Pay didn't start. Check you're online and try again."));
      }, 30000);
      readerWait.current = (readers) => {
        if (!readers.length) return;
        clearTimeout(timer);
        readerWait.current = null;
        resolve(readers[0]);
      };
      discoverReaders({ discoveryMethod: "tapToPay", simulated: terminalMode() === "test" }).then((r) => {
        if (r.error && readerWait.current) {
          clearTimeout(timer);
          readerWait.current = null;
          reject(r.error);
        }
      });
    });
    setStep("connecting");
    const c = await connectReader({
      discoveryMethod: "tapToPay",
      reader,
      locationId,
      merchantDisplayName: merchantName ?? undefined,
      tosAcceptancePermitted: true,
      autoReconnectOnUnexpectedDisconnect: true,
    });
    if (c.error) throw c.error;
  }

  async function start() {
    setErr(null);
    setHint(null);
    const ok = await confirm(`Take ${money(totalCents)}?`, `Your client taps their card or phone on this phone.${tipCents ? ` Includes a ${money(tipCents)} tip.` : ""}`, "Take payment");
    if (!ok) return;
    try {
      setStep("starting");
      if (Platform.OS === "android") {
        const perm = await requestNeededAndroidPermissions({
          accessFineLocation: { title: "Location for card payments", message: "Stripe checks this phone's location to keep card payments safe.", buttonPositive: "Allow" },
        });
        if (perm.error) throw new Error("Tap to Pay needs this phone's location. Allow it for Pixora Studio in your phone's Settings, then try again.");
      }
      if (!terminal.isInitialized) {
        const init = await initialize();
        if (init.error) throw init.error;
      }
      await ensureReader();

      setStep("preparing");
      const pi = await api.terminalPaymentIntent({ ...target, tipCents: tipCents || undefined });
      if (amountChanged(totalCents, pi.amountCents)) {
        const again = await confirm(
          `The amount is ${money(pi.amountCents)}`,
          `Pixora worked out ${money(pi.amountCents)} instead of ${money(totalCents)}${tipCents && pi.tipCents === 0 ? " because tips are off in your payment settings" : ", because the balance changed"}. Take ${money(pi.amountCents)}?`,
          "Take payment"
        );
        if (!again) {
          setStep("idle");
          return;
        }
      }
      const got = await retrievePaymentIntent(pi.clientSecret);
      if (got.error) throw got.error;

      setStep("tap");
      collecting.current = true;
      const collected = await collectPaymentMethod({ paymentIntent: got.paymentIntent });
      collecting.current = false;
      if (collected.error) throw collected.error;

      setStep("processing");
      setHint(null);
      const done = await confirmPaymentIntent({ paymentIntent: collected.paymentIntent });
      if (done.error) throw done.error;
      setCharged(pi.amountCents);
      setStep("done");
    } catch (e) {
      collecting.current = false;
      setStep("idle");
      setErr(plain(e));
    }
  }

  async function cancelTap() {
    await cancelCollectPaymentMethod().catch(() => null);
  }

  if (step === "done") {
    return (
      <View style={{ paddingHorizontal: space.xl }} accessibilityLiveRegion="polite">
        <Eyebrow tone="ink">{`${money(charged ?? totalCents)} TAKEN`}</Eyebrow>
        <T style={{ fontFamily: font.heavy, fontSize: 24, marginTop: 6, marginBottom: space.lg }}>{SUCCESS}.</T>
        <Button label="Done" onPress={onDone} />
      </View>
    );
  }

  const busy = step !== "idle";
  return (
    <View style={{ paddingHorizontal: space.xl }}>
      {err ? <Notice tone="error">{err}</Notice> : null}
      {busy ? (
        <View style={{ paddingVertical: space.lg }} accessibilityLiveRegion="polite">
          <T style={{ fontFamily: font.bold, fontSize: 20 }}>{STEP_TEXT[step]}</T>
          {hint ? <T style={{ color: color.pick, marginTop: space.sm }}>{hint}</T> : null}
          {step === "tap" ? <Button kind="outline" label="Cancel" onPress={cancelTap} style={{ marginTop: space.lg }} /> : null}
        </View>
      ) : (
        <Button label={`Take ${money(totalCents)}`} onPress={start} />
      )}
    </View>
  );
}
