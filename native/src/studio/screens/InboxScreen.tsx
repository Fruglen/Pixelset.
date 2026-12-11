// INBOX: conversations with clients, unread first in red.
import { View } from "react-native";
import { color } from "../../theme";
import { Button, Empty, Hero, Loading, Mono, Row, Screen, useLoad } from "../../ui";
import { Icon } from "../../ui/Icon";
import { ago } from "../../lib/format";
import { api } from "../data";
import { ErrorNote, NotYet, useReloadOnFocus, useStudioNav } from "../components";

export default function InboxScreen() {
  const nav = useStudioNav();
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api.inbox(), []);
  useReloadOnFocus(refresh);
  const rows = data?.ready ? [...data.items].sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)) : [];
  const unread = rows.filter((t) => t.unread).length;
  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <Hero
        title="Inbox"
        sub={data?.ready ? (unread ? `${unread} UNREAD` : "ALL READ") : undefined}
        right={<Button small label="Write" icon={<Icon name="send" tint={color.paper} size={18} />} onPress={() => nav.navigate("Compose")} accessibilityLabel="Write a new email" />}
      />
      {loading && !data ? <Loading label="Loading messages" /> : null}
      {error ? <ErrorNote message={error} onRetry={reload} /> : null}
      {data && !data.ready ? <NotYet title="Your conversations show here soon" sub="The inbox arrives with the next Pixora server update. You can already write to a client from here." /> : null}
      {data?.ready && rows.length === 0 ? <Empty title="No messages yet" sub="Emails with your clients show up here." action="Write an email" onAction={() => nav.navigate("Compose")} /> : null}
      {rows.map((t, i) => (
        <Row
          key={t.id}
          n={t.unread ? "●" : i + 1}
          tone={t.unread ? "pick" : undefined}
          title={t.contactName || "Unknown sender"}
          sub={`${t.subject}${t.preview ? ` · ${t.preview}` : ""}`}
          last={i === rows.length - 1}
          accessibilityLabel={`${t.unread ? "Unread. " : ""}${t.contactName}. ${t.subject}. ${ago(t.updatedAt)}`}
          onPress={() => nav.navigate("Thread", { id: t.id, thread: t })}
          right={<View style={{ alignItems: "flex-end" }}><Mono>{ago(t.updatedAt).replace(" ago", "").toUpperCase()}</Mono></View>}
        />
      ))}
    </Screen>
  );
}
