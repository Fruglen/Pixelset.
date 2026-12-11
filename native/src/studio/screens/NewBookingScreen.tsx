// Book a session from the phone (a custom session, the same as "New booking"
// on the web without picking a session type).
import { useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Eyebrow, Field, Hero, Notice, Screen, T } from "../../ui";
import { money, parseMoney } from "../../lib/format";
import type { Contact } from "../../api/studio";
import { api } from "../data";
import { Chips, ContactPicker, TopBar, WeekStrip, confirm, studioStyles, tell } from "../components";
import { addDays, checkNewBooking, parseTimeInput, timeLabel, ymd } from "../logic";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "NewBooking">;

export default function NewBookingScreen({ route, navigation }: Props) {
  const p = route.params ?? {};
  const [contact, setContact] = useState<Contact | null>(p.contact ?? null);
  const [clientName, setClientName] = useState("");
  const [clientEmail, setClientEmail] = useState("");
  const [clientPhone, setClientPhone] = useState("");
  const [title, setTitle] = useState("");
  const [date, setDate] = useState(p.date ?? ymd(new Date()));
  const [anchor, setAnchor] = useState(() => new Date(`${p.date ?? ymd(new Date())}T12:00:00`));
  const [timeText, setTimeText] = useState("10:00 AM");
  const [duration, setDuration] = useState("60");
  const [price, setPrice] = useState("");
  const [mode, setMode] = useState<"CONFIRMED" | "AWAITING_CLIENT">("CONFIRMED");
  const [emailClient, setEmailClient] = useState<"yes" | "no">("yes");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  const email = contact?.email || clientEmail.trim();
  const name = contact?.name || clientName.trim();

  async function submit() {
    setErr(null);
    const e = checkNewBooking({ clientName, clientEmail, title, date, time: timeText, duration, price, awaitingClient: mode === "AWAITING_CLIENT", hasContact: !!contact });
    if (contact && mode === "AWAITING_CLIENT" && !contact.email) e.clientEmail = "This contact has no email, so they can't finish their booking online.";
    setErrors(e);
    if (Object.keys(e).length) return;
    const time = parseTimeInput(timeText)!;
    const priceCents = price.trim() ? parseMoney(price) ?? 0 : 0;
    const sends = mode === "AWAITING_CLIENT" || (emailClient === "yes" && !!email);
    const when = `${new Date(`${date}T12:00:00`).toDateString()} at ${timeLabel(time)}`;
    const ok = await confirm(
      sends ? `Book and email ${name || "the client"}?` : "Book this session?",
      `${title.trim()}, ${when}${priceCents ? `, ${money(priceCents)}` : ""}.${
        mode === "AWAITING_CLIENT" ? ` Pixora emails ${email} a link to finish their booking.` : sends ? ` Pixora emails ${email} a confirmation.` : ""
      }`,
      "Book it"
    );
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api.createBooking({
        mode,
        contactId: contact?.id,
        clientName,
        clientEmail,
        clientPhone,
        title: title.trim(),
        date,
        time,
        durationMin: Math.round(Number(duration)),
        priceCents,
        sendConfirmation: emailClient === "yes",
      });
      tell(mode === "AWAITING_CLIENT" ? "Time held" : "Booked", r.delivery ? `Saved to your calendar. ${r.delivery}` : "Saved to your calendar.");
      navigation.goBack();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Couldn't book it. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.paper }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <TopBar title="New booking" />
        <Hero title="Book a session" sub="A custom session. To use a session type with its own price and contract, book it in Pixora on the web." />
        {err ? <Notice tone="error">{err}</Notice> : null}

        <View style={studioStyles.pad}>
          <Eyebrow tone="ink" style={{ marginBottom: space.md }}>01 · CLIENT</Eyebrow>
          <ContactPicker value={contact} onChange={setContact} />
          {!contact ? (
            <>
              <Field label="Client name" value={clientName} onChangeText={setClientName} error={errors.clientName} autoCapitalize="words" />
              <Field label="Client email" value={clientEmail} onChangeText={setClientEmail} error={errors.clientEmail} autoCapitalize="none" keyboardType="email-address" autoCorrect={false} hint="Needed to email them a confirmation" />
              <Field label="Client phone (optional)" value={clientPhone} onChangeText={setClientPhone} keyboardType="phone-pad" />
            </>
          ) : errors.clientEmail ? <T style={{ color: color.pick, marginBottom: space.md }}>{errors.clientEmail}</T> : null}

          <Eyebrow tone="ink" style={{ marginVertical: space.md }}>02 · SESSION</Eyebrow>
          <Field label="Session" value={title} onChangeText={setTitle} error={errors.title} placeholder="Family session" autoCapitalize="sentences" />
        </View>

        <Eyebrow style={{ marginHorizontal: space.xl, marginBottom: 6 }}>DAY</Eyebrow>
        <WeekStrip anchor={anchor} selected={date} onSelect={(k) => setDate(k)} onWeek={(d) => { const a = addDays(anchor, d * 7); setAnchor(a); }} />
        {errors.date ? <T style={{ color: color.pick, marginHorizontal: space.xl, marginTop: 6 }}>{errors.date}</T> : null}

        <View style={[studioStyles.pad, { marginTop: space.lg }]}>
          <View style={{ flexDirection: "row", gap: space.md }}>
            <View style={{ flex: 1 }}>
              <Field label="Start time" value={timeText} onChangeText={setTimeText} error={errors.time} placeholder="2:30 PM" autoCapitalize="none" hint={parseTimeInput(timeText) ? timeLabel(parseTimeInput(timeText)!) : undefined} />
            </View>
            <View style={{ width: 120 }}>
              <Field label="Minutes" value={duration} onChangeText={setDuration} error={errors.duration} keyboardType="number-pad" />
            </View>
          </View>
          <Field label="Price (optional)" value={price} onChangeText={setPrice} error={errors.price} keyboardType="decimal-pad" placeholder="250.00" />

          <Eyebrow tone="ink" style={{ marginVertical: space.md }}>03 · HOW IT'S BOOKED</Eyebrow>
          <Chips
            label="How it's booked"
            value={mode}
            onChange={setMode}
            items={[
              { key: "CONFIRMED", label: "Confirmed now" },
              { key: "AWAITING_CLIENT", label: "Client finishes online" },
            ]}
          />
          <T style={{ color: color.muted, fontSize: 14, marginTop: 8 }}>
            {mode === "CONFIRMED" ? "The session is booked straight away." : "The time is held and your client gets a link to finish their booking."}
          </T>
          {mode === "CONFIRMED" ? (
            <View style={{ marginTop: space.lg }}>
              <Eyebrow style={{ marginBottom: 8 }}>EMAIL A CONFIRMATION</Eyebrow>
              <Chips label="Email a confirmation" value={emailClient} onChange={setEmailClient} items={[{ key: "yes", label: "Yes" }, { key: "no", label: "No" }]} />
            </View>
          ) : null}

          <Button label="Book session" busy={busy} onPress={submit} style={{ marginTop: space.xl }} />
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
