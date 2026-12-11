// One conversation, oldest message first, with a reply button.
import { useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Empty, Eyebrow, Hero, Loading, Screen, T, useLoad } from "../../ui";
import { dateStamp, time } from "../../lib/format";
import { api } from "../data";
import { ErrorNote, NotYet, TopBar, confirm, studioStyles, useReloadOnFocus } from "../components";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "Thread">;

export default function ThreadScreen({ route, navigation }: Props) {
  const { id } = route.params;
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api.thread(id, route.params.thread), [id]);
  useReloadOnFocus(refresh);
  const thread = (data?.ready ? data.item.thread : null) ?? route.params.thread ?? null;
  const messages = data?.ready ? [...data.item.messages].sort((a, b) => a.sentAt.localeCompare(b.sentAt)) : [];
  const to = thread?.contactEmail ?? "";
  const subject = thread?.subject ? (/^re:/i.test(thread.subject) ? thread.subject : `Re: ${thread.subject}`) : "";
  const last = [...messages].reverse().find((m) => m.direction === "in");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  async function act(key: string, fn: () => Promise<unknown>, after: () => void) {
    setBusy(key);
    setErr(null);
    try {
      await fn();
      after();
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <TopBar title="Conversation" />
      <Hero title={thread?.contactName || "Conversation"} sub={thread?.subject || undefined} />
      {loading && !data ? <Loading label="Loading messages" /> : null}
      {error ? <ErrorNote message={error} onRetry={reload} /> : null}
      {data && !data.ready ? <NotYet title="Messages show here soon" sub="Conversations arrive with the next Pixora server update." /> : null}
      {data?.ready && !thread ? <Empty title="That message isn't in your inbox any more" sub="It may have been deleted on the web." /> : null}
      {data?.ready && thread && messages.length === 0 ? <Empty title="This message has no text" /> : null}
      {err ? <ErrorNote message={err} /> : null}
      {messages.map((m) => {
        const mine = m.direction === "out";
        return (
          <View key={m.id} style={{ marginHorizontal: space.xl, marginBottom: space.md, padding: space.lg, backgroundColor: mine ? color.wash : color.paper, borderWidth: mine ? 0 : 1, borderColor: color.rule, marginLeft: mine ? space.xxl * 2 : space.xl, marginRight: mine ? space.xl : space.xxl * 2 }}>
            <Eyebrow>{`${mine ? "YOU" : (m.from || thread?.contactName || "THEM").toUpperCase()} · ${dateStamp(m.sentAt)} · ${time(m.sentAt)}`}</Eyebrow>
            <T style={{ marginTop: 6, lineHeight: 23 }}>{m.body}</T>
          </View>
        );
      })}
      {thread ? (
        <View style={studioStyles.actions}>
          {to ? <Button label="Reply" onPress={() => navigation.navigate("Compose", { to, name: thread.contactName ?? "", subject, quote: last?.body })} /> : <T style={{ color: color.muted }}>This message has no email address to reply to.</T>}
          <Button kind="outline" label="Mark as unread" busy={busy === "unread"} disabled={!!busy} onPress={() => act("unread", () => api.markMessage(thread.id, false), () => navigation.goBack())} />
          <Button
            kind="text"
            label="Delete message"
            busy={busy === "delete"}
            disabled={!!busy}
            onPress={async () => {
              const ok = await confirm("Delete this message?", "It's removed from your Pixora inbox on every device. This can't be undone.", "Delete", true);
              if (ok) await act("delete", () => api.deleteMessage(thread.id), () => navigation.goBack());
            }}
          />
        </View>
      ) : null}
    </Screen>
  );
}
