// One contract, quote or questionnaire: rename it, set the client, edit a
// contract's wording while it's unsigned, and send it (always asks first).
import { useEffect, useState } from "react";
import { Share, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Divider, Eyebrow, Field, Hero, Loading, Notice, Screen, T, useLoad } from "../../ui";
import { dateStamp } from "../../lib/format";
import type { Contact, StudioDocument } from "../../api/studio";
import { api, apiBase } from "../data";
import { Chips, ContactPicker, ErrorNote, Facts, NotYet, TopBar, confirm, studioStyles } from "../components";
import { EMAIL_RE, KIND_LABEL, docStatusLabel } from "../logic";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "DocumentDetail">;

async function findDoc(kind: StudioDocument["kind"], id: string, given?: StudioDocument) {
  try {
    const r = await api.documents(kind);
    if (r.ready) return r.items.find((d) => d.id === id) ?? given ?? null;
    return given ?? null;
  } catch (e) {
    if (given) return given;
    throw e;
  }
}

function contactFrom(doc: StudioDocument | null): Contact | null {
  if (!doc?.contactId) return null;
  return { id: doc.contactId, name: doc.clientName || "Client", email: doc.clientEmail ?? "", phone: "" };
}

export default function DocumentDetailScreen({ route, navigation }: Props) {
  const { kind, id } = route.params;
  const label = KIND_LABEL[kind];
  const { data, error, loading, reload } = useLoad(() => findDoc(kind, id, route.params.doc), [kind, id]);
  const [doc, setDoc] = useState<StudioDocument | null>(route.params.doc ?? null);
  const [title, setTitle] = useState(route.params.doc?.title ?? "");
  const [body, setBody] = useState(route.params.doc?.body ?? "");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  // Questionnaires go to a contact or to a typed-in name and email.
  const [qTo, setQTo] = useState<"contact" | "email">("contact");
  const [qContact, setQContact] = useState<Contact | null>(null);
  const [qName, setQName] = useState("");
  const [qEmail, setQEmail] = useState("");
  const [sentLink, setSentLink] = useState<string | null>(null);

  useEffect(() => {
    if (data) {
      setDoc(data);
      setTitle(data.title);
      if (typeof data.body === "string") setBody(data.body);
    }
  }, [data]);

  async function run(key: string, fn: () => Promise<string | void>) {
    setBusy(key);
    setErr(null);
    setDone(null);
    try {
      const m = await fn();
      if (m) setDone(m);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  if (!doc) {
    return (
      <Screen>
        <TopBar title={label.many} />
        {loading ? <Loading label={`Loading ${label.one}`} /> : null}
        {error ? <ErrorNote message={error} onRetry={reload} /> : null}
        {!loading && !error ? (
          data === null ? <NotYet title={`This ${label.one} can't be shown yet`} sub="The paperwork list arrives with the next Pixora server update." /> : null
        ) : null}
      </Screen>
    );
  }

  const status = doc.status.toUpperCase();
  const isDraft = status === "DRAFT";
  const locked = ["SIGNED", "COMPLETED", "ACCEPTED", "CANCELLED", "DECLINED", "EXPIRED"].includes(status);
  const client = contactFrom(doc);
  const canEditBody = kind === "contract" && !locked && typeof doc.body === "string";

  const saveTitle = () =>
    run("title", async () => {
      const t = title.trim();
      if (!t) throw new Error("Give it a name first.");
      if (kind === "contract") await api.updateContract(doc.id, { title: t });
      else if (kind === "quote") await api.updateQuote(doc.id, { title: t });
      else await api.renameQuestionnaire(doc.id, t);
      setDoc({ ...doc, title: t });
      return "Name saved.";
    });

  const saveBody = () =>
    run("body", async () => {
      await api.updateContract(doc.id, { body });
      setDoc({ ...doc, body });
      return "Wording saved.";
    });

  const setClient = (c: Contact | null) => {
    if (!c) return;
    run("client", async () => {
      if (kind === "contract") await api.updateContract(doc.id, { contactId: c.id });
      else await api.updateQuote(doc.id, { contactId: c.id });
      setDoc({ ...doc, contactId: c.id, clientName: c.name, clientEmail: c.email });
      return `${c.name} is now the client.`;
    });
  };

  const sendIt = () =>
    run("send", async () => {
      if (!client) throw new Error("Choose the client first. Pixora emails it to them.");
      if (!client.email) throw new Error(`${client.name} has no email address in Pixora. Add one on the web first.`);
      if (kind === "contract" && typeof doc.body === "string" && !doc.body.trim()) throw new Error("This contract has no wording yet. Add it above before sending.");
      const ok = await confirm(`Send this ${label.one}?`, `Pixora will email "${doc.title}" to ${client.name} (${client.email}) with a link to ${kind === "contract" ? "review and sign" : "review and accept"}.`, "Send");
      if (!ok) return;
      if (kind === "contract") await api.sendContract(doc.id);
      else await api.sendQuote(doc.id);
      setDoc({ ...doc, status: "SENT" });
      return `Sent to ${client.name}.`;
    });

  const sendQuestionnaire = () =>
    run("qsend", async () => {
      let to: { contactId: string } | { email: string; name: string };
      let who: string;
      if (qTo === "contact") {
        if (!qContact) throw new Error("Choose who it goes to.");
        if (!qContact.email) throw new Error(`${qContact.name} has no email address in Pixora.`);
        to = { contactId: qContact.id };
        who = `${qContact.name} (${qContact.email})`;
      } else {
        if (!qName.trim()) throw new Error("Enter their name.");
        if (!EMAIL_RE.test(qEmail.trim())) throw new Error("Enter a valid email address.");
        to = { email: qEmail.trim(), name: qName.trim() };
        who = `${qName.trim()} (${qEmail.trim()})`;
      }
      const ok = await confirm("Send this questionnaire?", `Pixora will email "${doc.title}" to ${who}.`, "Send");
      if (!ok) return;
      const r = await api.sendQuestionnaire(doc.id, to);
      setSentLink(r.link ? (r.link.startsWith("http") ? r.link : `${apiBase}${r.link}`) : null);
      return /^delivered/i.test(r.delivery || "") ? `Sent to ${who}.` : `Pixora made the link for ${who}, but the email didn't go out (${r.delivery || "no email service connected"}). Share the link yourself.`;
    });

  return (
    <Screen>
      <TopBar title={label.many} />
      <Hero eyebrow={label.one.toUpperCase()} title={doc.title || `Untitled ${label.one}`} sub={docStatusLabel(doc.status)} />
      <Facts
        rows={[
          ["Client", kind === "questionnaire" ? null : doc.clientName || "Not chosen yet"],
          ["Status", docStatusLabel(doc.status)],
          ["Updated", doc.updatedAt ? dateStamp(doc.updatedAt) : null],
        ]}
      />
      {err ? <Notice tone="error">{err}</Notice> : null}
      {done ? <Notice tone="ok">{done}</Notice> : null}

      <Divider />
      <View style={[studioStyles.pad, { paddingTop: space.lg }]}>
        {!locked ? (
          <>
            <Field label="Name" value={title} onChangeText={setTitle} autoCapitalize="sentences" />
            {title.trim() !== doc.title ? <Button kind="outline" label="Save name" busy={busy === "title"} onPress={saveTitle} style={{ marginBottom: space.lg }} /> : null}
          </>
        ) : (
          <T style={{ color: color.muted, marginBottom: space.lg }}>{`This ${label.one} is ${docStatusLabel(doc.status).toLowerCase()}, so it can't be changed.`}</T>
        )}

        {canEditBody ? (
          <>
            <Field label="Contract wording" value={body} onChangeText={setBody} multiline style={{ height: 220 }} hint="What your client reads and signs." />
            {body !== (doc.body ?? "") ? <Button kind="outline" label="Save wording" busy={busy === "body"} onPress={saveBody} style={{ marginBottom: space.lg }} /> : null}
          </>
        ) : kind === "contract" && !locked ? (
          <T style={{ color: color.muted, fontSize: 14, marginBottom: space.lg }}>To change the wording or fill-in fields of this contract, open it in Pixora on the web.</T>
        ) : null}

        {kind !== "questionnaire" && isDraft ? (
          <>
            {busy === "client" ? <Loading label="Saving client" /> : <ContactPicker label="Client" value={client} onChange={setClient} />}
            <Button label={`Send ${label.one}`} busy={busy === "send"} onPress={sendIt} />
          </>
        ) : null}
        {kind !== "questionnaire" && status === "SENT" ? (
          <T style={{ color: color.muted }}>{`Sent to ${doc.clientName || "the client"}. You'll get an alert when they ${kind === "contract" ? "sign" : "answer"}.`}</T>
        ) : null}
        {!isDraft && doc.clientUrl && !sentLink ? (
          <Button kind="outline" label={`Share the client's link`} onPress={() => Share.share({ message: `${doc.title || label.one}: ${doc.clientUrl}`, url: doc.clientUrl }).catch(() => null)} style={{ marginTop: space.md }} />
        ) : null}

        {kind === "questionnaire" && !locked ? (
          <>
            <Eyebrow style={{ marginBottom: space.sm }}>SEND IT TO</Eyebrow>
            <Chips
              label="Send it to"
              value={qTo}
              onChange={setQTo}
              items={[
                { key: "contact", label: "A contact" },
                { key: "email", label: "Someone new" },
              ]}
            />
            <View style={{ height: space.md }} />
            {qTo === "contact" ? (
              <ContactPicker label="Contact" value={qContact} onChange={setQContact} />
            ) : (
              <>
                <Field label="Their name" value={qName} onChangeText={setQName} autoCapitalize="words" />
                <Field label="Their email" value={qEmail} onChangeText={setQEmail} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" />
              </>
            )}
            <Button label="Send questionnaire" busy={busy === "qsend"} onPress={sendQuestionnaire} />
            {sentLink ? (
              <Button kind="text" label="Share the link yourself" onPress={() => Share.share({ message: sentLink, url: sentLink })} style={{ marginTop: space.sm }} />
            ) : null}
            <T style={{ color: color.muted, fontSize: 14, marginTop: space.lg }}>To change the questions, open this questionnaire in Pixora on the web.</T>
          </>
        ) : null}
        <Button kind="text" label="Back to the list" onPress={() => navigation.goBack()} style={{ marginTop: space.lg }} />
      </View>
    </Screen>
  );
}
