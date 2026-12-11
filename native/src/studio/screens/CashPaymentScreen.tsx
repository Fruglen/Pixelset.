// Record money the client paid outside Pixora (cash, check, bank transfer).
// POST /api/v1/studio/invoices/{id}/payments pays the chosen instalment, or the
// next open one, or the whole balance when the invoice has no schedule. Pixora
// doesn't charge anything or email the client. A double tap never records twice.
import { useEffect, useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, font, space } from "../../theme";
import { Button, Eyebrow, Field, Hero, Loading, Notice, Screen, T, useLoad } from "../../ui";
import { dateStamp, money } from "../../lib/format";
import type { OfflineMethod } from "../../api/studio";
import { api } from "../data";
import { Chips, ErrorNote, NotYet, TopBar, confirm, studioStyles, tell } from "../components";
import { METHOD_LABEL, cashNote, paymentToRecord } from "../logic";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "CashPayment">;

export default function CashPaymentScreen({ route, navigation }: Props) {
  const given = route.params.invoice;
  const { data, error, loading, reload } = useLoad(() => api.invoice(given.id), [given.id]);
  const inv = data?.ready ? data.item : null;
  const [method, setMethod] = useState<OfflineMethod>("cash");
  const [part, setPart] = useState<string | null>(null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const who = (inv ?? given).clientName || "your client";

  useEffect(() => {
    if (inv && !part) setPart(paymentToRecord(inv)?.installmentId ?? null);
  }, [inv, part]);

  const header = (
    <>
      <TopBar title="Record a payment" />
      <Hero eyebrow={`INVOICE ${given.number}`.trim()} title="Record a payment" sub={who} />
    </>
  );
  if (loading && !data) return <Screen>{header}<Loading label="Loading the invoice" /></Screen>;
  if (error) return <Screen>{header}<ErrorNote message={error} onRetry={reload} /></Screen>;
  if (data && !data.ready) return <Screen>{header}<NotYet title="Recording payments arrives soon" sub="This needs the next Pixora server update. Record it in Pixora on the web for now." /></Screen>;
  if (!inv) return null;

  const target = paymentToRecord(inv, part);
  const open = inv.payments.filter((p) => !p.paidAt);
  const methods = inv.paymentMethods.length ? inv.paymentMethods : (Object.keys(METHOD_LABEL) as OfflineMethod[]).map((id) => ({ id, label: METHOD_LABEL[id] }));

  async function submit() {
    if (!inv || !target) return;
    setErr(null);
    const ok = await confirm(
      `Record ${money(target.cents)} paid by ${METHOD_LABEL[method].toLowerCase()}?`,
      `${target.label} on invoice ${inv.number} from ${who}. Pixora doesn't charge anything or email the client.`,
      "Record payment"
    );
    if (!ok) return;
    setBusy(true);
    try {
      const fresh = await api.recordPayment(inv.id, method, target.installmentId);
      let extra = "";
      if (note.trim() && inv.contactId) {
        try {
          await api.addContactNote(inv.contactId, cashNote(inv.number, target.cents, note, new Date(), method));
          extra = ` Your note is saved on ${who}'s contact.`;
        } catch {
          extra = " The payment is recorded, but your note couldn't be saved.";
        }
      }
      tell("Payment recorded", `${fresh.status === "PAID" ? `Invoice ${inv.number} is paid in full.` : `${money(fresh.dueCents)} is still owed on invoice ${inv.number}.`}${extra}`);
      navigation.goBack();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't record the payment. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  if (!inv.canRecordPayment) {
    return (
      <Screen>
        {header}
        <Notice>Your role on this studio can't record payments. Ask the studio owner.</Notice>
      </Screen>
    );
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.paper }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        {header}
        {err ? <Notice tone="error">{err}</Notice> : null}
        {!target ? (
          <Notice tone="ok">Nothing is owed on this invoice.</Notice>
        ) : (
          <>
            <View style={[studioStyles.pad, { paddingBottom: space.lg }]}>
              <Eyebrow>{target.label.toUpperCase()}</Eyebrow>
              <T style={{ fontFamily: font.heavy, fontSize: 32, marginTop: 4 }}>{money(target.cents)}</T>
              {inv.dueCents !== target.cents ? <T style={{ color: color.muted }}>{`${money(inv.dueCents)} owed in total`}</T> : null}
            </View>
            {open.length > 1 ? (
              <View style={[studioStyles.pad, { paddingBottom: space.lg }]}>
                <Eyebrow style={{ marginBottom: space.sm }}>WHICH PAYMENT</Eyebrow>
                <Chips label="Which payment" items={open.map((p) => ({ key: p.id, label: `${p.label || "Payment"} · ${money(p.amountCents)} · ${dateStamp(p.dueDate)}` }))} value={target.installmentId ?? null} onChange={setPart} />
              </View>
            ) : null}
            <View style={[studioStyles.pad, { paddingBottom: space.lg }]}>
              <Eyebrow style={{ marginBottom: space.sm }}>HOW THEY PAID</Eyebrow>
              <Chips label="How they paid" items={methods.map((m) => ({ key: m.id, label: m.label }))} value={method} onChange={setMethod} />
            </View>
            <View style={studioStyles.pad}>
              <Field
                label="Note (optional)"
                value={note}
                onChangeText={setNote}
                multiline
                editable={!!inv.contactId}
                placeholder={inv.contactId ? "Check number 1042, handed over at the session" : ""}
                hint={inv.contactId ? "Private. Saved on the client's contact, never sent to them." : "This invoice has no client linked, so a note can't be saved with it."}
              />
              <Button label={`Record ${money(target.cents)}`} busy={busy} onPress={submit} />
              <T style={{ color: color.muted, fontSize: 14, marginTop: space.md }}>Card payments are recorded on their own when the card company confirms them.</T>
            </View>
          </>
        )}
      </Screen>
    </KeyboardAvoidingView>
  );
}
