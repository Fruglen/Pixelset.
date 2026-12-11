// Make a contract, quote or questionnaire. It starts as a draft; nothing is
// sent until the photographer presses Send on the next screen.
import { useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Eyebrow, Field, Hero, Notice, Screen, T } from "../../ui";
import { parseMoney } from "../../lib/format";
import type { Contact, StudioDocument } from "../../api/studio";
import { api } from "../data";
import { Chips, ContactPicker, TopBar } from "../components";
import { KIND_LABEL } from "../logic";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "NewDocument">;

export default function NewDocumentScreen({ route, navigation }: Props) {
  const { kind } = route.params;
  const label = KIND_LABEL[kind];
  const [title, setTitle] = useState("");
  const [client, setClient] = useState<Contact | null>(null);
  const [body, setBody] = useState("");
  const [qKind, setQKind] = useState<"STANDARD" | "FEEDBACK">("STANDARD");
  const [line, setLine] = useState("");
  const [amount, setAmount] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function make() {
    setErr(null);
    const e: Record<string, string> = {};
    if (!title.trim()) e.title = `Give the ${label.one} a name`;
    let cents = 0;
    if (kind === "quote" && (line.trim() || amount.trim())) {
      const p = parseMoney(amount);
      if (p === null || p <= 0) e.amount = "Enter the price, like 450";
      else cents = p;
      if (!line.trim()) e.line = "Say what the price is for";
    }
    setErrors(e);
    if (Object.keys(e).length) return;

    setBusy(true);
    let made: string | null = null;
    try {
      const t = title.trim();
      let doc: StudioDocument;
      if (kind === "contract") {
        const r = await api.createContract({ title: t, contactId: client?.id });
        made = r.id;
        if (body.trim()) await api.updateContract(r.id, { body });
        doc = { id: r.id, kind, title: t, clientName: client?.name ?? "", clientEmail: client?.email ?? null, contactId: client?.id ?? null, status: "DRAFT", updatedAt: new Date().toISOString(), body };
      } else if (kind === "quote") {
        const r = await api.createQuote({ title: t, contactId: client?.id });
        made = r.id;
        if (cents > 0) await api.updateQuote(r.id, { items: [{ description: line.trim(), qty: 1, unitCents: cents }] });
        doc = { id: r.id, kind, title: t, clientName: client?.name ?? "", clientEmail: client?.email ?? null, contactId: client?.id ?? null, status: "DRAFT", updatedAt: new Date().toISOString() };
      } else {
        const r = await api.createQuestionnaire({ name: t, kind: qKind });
        made = r.id;
        doc = { id: r.id, kind, title: t, clientName: "", status: "", updatedAt: new Date().toISOString() };
      }
      navigation.replace("DocumentDetail", { kind, id: doc.id, doc });
    } catch (e2) {
      const m = e2 instanceof Error ? e2.message : "Couldn't make it. Please try again.";
      setErr(made ? `The ${label.one} was made, but the last step didn't save: ${m}` : m);
      if (made) navigation.replace("DocumentDetail", { kind, id: made });
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.paper }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen>
        <TopBar title={`New ${label.one}`} />
        <Hero title={`New ${label.one}`} sub="Saved as a draft. You choose when to send it." />
        {err ? <Notice tone="error">{err}</Notice> : null}
        <View style={{ paddingHorizontal: space.xl }}>
          <Field
            label="Name"
            value={title}
            onChangeText={setTitle}
            error={errors.title}
            autoCapitalize="sentences"
            placeholder={kind === "contract" ? "Wedding photography agreement" : kind === "quote" ? "Family session, spring" : "Before your wedding"}
          />
          {kind !== "questionnaire" ? <ContactPicker label="Client (you can add this later)" value={client} onChange={setClient} /> : null}

          {kind === "contract" ? (
            <Field label="Contract wording" value={body} onChangeText={setBody} multiline style={{ height: 200 }} hint="Paste or type the terms. You can also add them later." />
          ) : null}

          {kind === "quote" ? (
            <>
              <Eyebrow style={{ marginBottom: space.sm }}>FIRST LINE (OPTIONAL)</Eyebrow>
              <Field label="What it's for" value={line} onChangeText={setLine} error={errors.line} placeholder="Two-hour session and 40 edited photos" />
              <Field label="Price" value={amount} onChangeText={setAmount} error={errors.amount} keyboardType="decimal-pad" placeholder="450" />
            </>
          ) : null}

          {kind === "questionnaire" ? (
            <>
              <Eyebrow style={{ marginBottom: space.sm }}>KIND</Eyebrow>
              <Chips
                label="Kind of questionnaire"
                value={qKind}
                onChange={setQKind}
                items={[
                  { key: "STANDARD", label: "Questions before" },
                  { key: "FEEDBACK", label: "Feedback after" },
                ]}
              />
              <T style={{ color: color.muted, fontSize: 14, marginVertical: space.md }}>
                {qKind === "FEEDBACK" ? "Starts with four feedback questions, like a rating and a testimonial." : "Starts with two questions: the occasion, and anything to know beforehand. Change them in Pixora on the web."}
              </T>
            </>
          ) : null}

          <T style={{ color: color.muted, fontSize: 14, marginBottom: space.lg }}>
            {`Starting from one of your saved templates is on the web for now.`}
          </T>
          <Button label={`Make ${label.one}`} busy={busy} onPress={make} />
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
