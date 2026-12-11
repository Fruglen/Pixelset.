// One person: call, email, start a booking or invoice, and keep private notes.
import { useEffect, useState } from "react";
import { Linking, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Divider, Field, Hero, Loading, Mono, Notice, Screen, SectionHead, T, useLoad } from "../../ui";
import { Icon } from "../../ui/Icon";
import { dateStamp } from "../../lib/format";
import type { Contact, ContactNote } from "../../api/studio";
import { api } from "../data";
import { ErrorNote, Facts, NotYet, TopBar, studioStyles, tell } from "../components";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "ContactDetail">;

export default function ContactDetailScreen({ route, navigation }: Props) {
  const { id } = route.params;
  const { data, error, loading, reload } = useLoad(() => api.contact(id), [id]);
  const [c, setC] = useState<Contact | null>(route.params.contact ?? null);
  const [added, setAdded] = useState<ContactNote[]>([]);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (data?.ready) {
      setC(data.item);
      setAdded([]);
    }
  }, [data]);

  if (!c) {
    return (
      <Screen>
        <TopBar title="Contact" />
        {loading ? <Loading label="Loading contact" /> : null}
        {error ? <ErrorNote message={error} onRetry={reload} /> : null}
        {data && !data.ready ? <NotYet title="Contacts show here soon" sub="Contact details arrive with the next Pixora server update." /> : null}
      </Screen>
    );
  }
  const person = c;

  const open = (url: string, what: string) =>
    Linking.openURL(url).catch(() => tell(`Couldn't open ${what}`, `This phone couldn't open ${what}.`));

  async function addNote() {
    const text = note.trim();
    if (!text) return;
    setBusy(true);
    setErr(null);
    try {
      const r = await api.addContactNote(person.id, text);
      setAdded((a) => [{ id: r.id, body: text, createdAt: new Date().toISOString() }, ...a]);
      setNote("");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save the note. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  const notes = [...added, ...[...(person.notes ?? [])].sort((a, b) => b.createdAt.localeCompare(a.createdAt))];

  return (
    <Screen>
      <TopBar title="Contact" />
      <Hero eyebrow={person.company ? person.company.toUpperCase() : undefined} title={person.name} />
      <View style={[studioStyles.pad, { flexDirection: "row", gap: space.sm, marginBottom: space.lg }]}>
        <Button
          style={{ flex: 1 }}
          kind="outline"
          label="Call"
          icon={<Icon name="phone" size={18} />}
          disabled={!person.phone}
          accessibilityLabel={person.phone ? `Call ${person.name}` : "No phone number"}
          onPress={() => open(`tel:${person.phone.replace(/[^\d+]/g, "")}`, "the phone app")}
        />
        <Button
          style={{ flex: 1 }}
          kind="outline"
          label="Email"
          icon={<Icon name="mail" size={18} />}
          disabled={!person.email}
          accessibilityLabel={person.email ? `Email ${person.name}` : "No email address"}
          onPress={() => navigation.navigate("Compose", { to: person.email, name: person.name })}
        />
      </View>
      <Facts
        rows={[
          ["Email", person.email ? <Mono>{person.email}</Mono> : "None saved"],
          ["Phone", person.phone || "None saved"],
          ["Company", person.company || null],
        ]}
      />
      {person.email ? (
        <View style={studioStyles.pad}>
          <Button kind="text" label="Open in my mail app instead" onPress={() => open(`mailto:${person.email}`, "your mail app")} style={{ alignSelf: "flex-start" }} />
        </View>
      ) : null}

      <View style={studioStyles.actions}>
        <Button kind="outline" label="Book a session" onPress={() => navigation.navigate("NewBooking", { contact: person })} />
        <Button kind="outline" label="Make an invoice" onPress={() => navigation.navigate("NewInvoice", { contact: person })} />
      </View>

      <SectionHead>PRIVATE NOTES</SectionHead>
      <View style={studioStyles.pad}>
        {err ? <Notice tone="error">{err}</Notice> : null}
        <Field label="Add a note" value={note} onChangeText={setNote} multiline style={{ height: 96 }} hint="Only you see this." />
        <Button kind="outline" label="Save note" busy={busy} disabled={!note.trim()} onPress={addNote} />
        <View style={{ height: space.lg }} />
        {loading && !data ? <Loading label="Loading notes" /> : null}
        {error ? <ErrorNote message={error} onRetry={reload} /> : null}
        {data && !data.ready && added.length === 0 ? (
          <T style={{ color: color.muted, fontSize: 14 }}>Earlier notes show here with the next Pixora server update. New notes save now.</T>
        ) : null}
        {data?.ready && notes.length === 0 ? <T style={{ color: color.muted }}>No notes yet.</T> : null}
        {notes.map((n, i) => (
          <View key={n.id}>
            {i > 0 ? <Divider /> : null}
            <View style={{ paddingVertical: space.md }}>
              <Mono>{dateStamp(n.createdAt)}</Mono>
              <T style={{ marginTop: 4 }}>{n.body}</T>
            </View>
          </View>
        ))}
      </View>
    </Screen>
  );
}
