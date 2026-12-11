// Everyone the studio works with, searchable.
import { useMemo, useState } from "react";
import { View } from "react-native";
import { space } from "../../theme";
import { Empty, Field, Hero, Loading, Row, Screen, useLoad } from "../../ui";
import { api } from "../data";
import { ErrorNote, NotYet, TopBar, useReloadOnFocus, useStudioNav } from "../components";

export default function ContactsScreen() {
  const nav = useStudioNav();
  const [q, setQ] = useState("");
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api.contacts(), []);
  useReloadOnFocus(refresh);
  const rows = useMemo(() => {
    if (!data?.ready) return [];
    const t = q.trim().toLowerCase();
    return [...data.items]
      .filter((c) => !t || c.name.toLowerCase().includes(t) || (c.email ?? "").toLowerCase().includes(t) || (c.phone ?? "").includes(t))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [data, q]);

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <TopBar title="Contacts" />
      <Hero title="Contacts" />
      {data?.ready && data.items.length > 0 ? (
        <View style={{ paddingHorizontal: space.xl }}>
          <Field label="Find someone" value={q} onChangeText={setQ} autoCapitalize="none" autoCorrect={false} placeholder="Name, email or phone" />
        </View>
      ) : null}
      {loading && !data ? <Loading label="Loading contacts" /> : null}
      {error ? <ErrorNote message={error} onRetry={reload} /> : null}
      {data && !data.ready ? <NotYet title="Your contacts show here soon" sub="The contact list arrives with the next Pixora server update." /> : null}
      {data?.ready && rows.length === 0 ? <Empty title={q ? "Nobody matches" : "No contacts yet"} sub={q ? undefined : "People who book, inquire or buy show up here."} /> : null}
      {rows.map((c, i) => (
        <Row
          key={c.id}
          n={c.name.trim().charAt(0).toUpperCase() || "·"}
          title={c.name}
          sub={[c.email, c.phone].filter(Boolean).join(" · ") || "No email or phone"}
          last={i === rows.length - 1}
          onPress={() => nav.navigate("ContactDetail", { id: c.id, contact: c })}
        />
      ))}
    </Screen>
  );
}
