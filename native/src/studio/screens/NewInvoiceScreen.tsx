// Make a draft invoice: from a booking (Pixora fills in the session and its
// add-ons), or for a client with one line of what you're charging for.
import { useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Eyebrow, Field, Hero, Notice, Screen, Strong, T } from "../../ui";
import { parseMoney } from "../../lib/format";
import type { Contact } from "../../api/studio";
import { api } from "../data";
import { ContactPicker, TopBar, studioStyles } from "../components";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "NewInvoice">;

export default function NewInvoiceScreen({ route, navigation }: Props) {
  const p = route.params ?? {};
  const fromBooking = !!p.bookingId;
  const [contact, setContact] = useState<Contact | null>(p.contact ?? null);
  const [title, setTitle] = useState(p.title ?? "");
  const [line, setLine] = useState("");
  const [amount, setAmount] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function submit() {
    setErr(null);
    const e: Record<string, string> = {};
    const cents = amount.trim() ? parseMoney(amount) : null;
    if (!fromBooking) {
      if (!line.trim()) e.line = "Say what you're charging for, like Wedding coverage";
      if (cents === null || cents <= 0) e.amount = "Enter an amount, like 1200.00";
    }
    setErrors(e);
    if (Object.keys(e).length) return;
    setBusy(true);
    try {
      const r = await api.createInvoice({ bookingId: p.bookingId, contactId: contact?.id, title: title.trim() || undefined });
      if (!fromBooking && cents) await api.updateInvoice(r.id, { items: [{ description: line.trim(), qty: 1, unitCents: cents }] });
      // Saved as a draft: nothing reaches the client until they choose Send on the next screen.
      navigation.replace("InvoiceDetail", {
        id: r.id,
        invoice: { id: r.id, number: "", clientName: contact?.name ?? p.clientName ?? "", totalCents: cents ?? 0, dueCents: cents ?? 0, status: "DRAFT", dueDate: null, token: "", title: title.trim() || null, contactId: contact?.id ?? null, bookingId: p.bookingId ?? null },
      });
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Couldn't make the invoice. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.paper }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <TopBar title="New invoice" />
        <Hero title="New invoice" sub="Saved as a draft. You check it, then send it." />
        {err ? <Notice tone="error">{err}</Notice> : null}
        <View style={studioStyles.pad}>
          {fromBooking ? (
            <View style={{ marginBottom: space.lg, padding: space.lg, backgroundColor: color.wash }}>
              <Eyebrow>FROM BOOKING</Eyebrow>
              <Strong style={{ marginTop: 4 }}>{p.title || "Session"}{p.clientName ? `, ${p.clientName}` : ""}</Strong>
              <T style={{ color: color.muted, fontSize: 14, marginTop: 4 }}>Pixora fills in the session price and any add-ons, and the client from the booking.</T>
            </View>
          ) : (
            <>
              <ContactPicker value={contact} onChange={setContact} />
              {!contact ? <T style={{ color: color.muted, fontSize: 14, marginTop: -8, marginBottom: space.lg }}>You can also leave the client empty and add them in Pixora on the web before sending.</T> : null}
              <Field label="What it's for" value={line} onChangeText={setLine} error={errors.line} placeholder="Wedding coverage" autoCapitalize="sentences" />
              <Field label="Amount" value={amount} onChangeText={setAmount} error={errors.amount} keyboardType="decimal-pad" placeholder="1200.00" hint="Your usual tax rate is added" />
            </>
          )}
          <Field label="Invoice title (optional)" value={title} onChangeText={setTitle} placeholder="Shown to your client" />
          <Button label="Save draft" busy={busy} onPress={submit} />
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
