// Contracts, quotes and questionnaires, one kind at a time.
import { useState } from "react";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Button, Empty, Hero, Loading, Mono, Row, Screen, Strip, useLoad } from "../../ui";
import { Icon } from "../../ui/Icon";
import { dateStamp } from "../../lib/format";
import type { DocKind } from "../../api/studio";
import { KIND_LABEL, docStatusLabel } from "../logic";
import { api } from "../data";
import { ErrorNote, NotYet, TopBar, useReloadOnFocus } from "../components";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "Documents">;

export default function DocumentsScreen({ route, navigation }: Props) {
  const [kind, setKind] = useState<DocKind>(route.params?.kind ?? "contract");
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api.documents(kind), [kind]);
  useReloadOnFocus(refresh);
  const rows = data?.ready ? data.items : [];
  const label = KIND_LABEL[kind];

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <TopBar title="Paperwork" />
      <Hero
        title={label.many}
        right={<Button small kind="outline" label="New" icon={<Icon name="plus" size={18} />} accessibilityLabel={`New ${label.one}`} onPress={() => navigation.navigate("NewDocument", { kind })} />}
      />
      <Strip
        label="Kind of paperwork"
        value={kind}
        onChange={setKind}
        items={[
          { key: "contract", label: "Contracts" },
          { key: "quote", label: "Quotes" },
          { key: "questionnaire", label: "Questionnaires" },
        ]}
      />
      {loading && !data ? <Loading label={`Loading ${label.many.toLowerCase()}`} /> : null}
      {error ? <ErrorNote message={error} onRetry={reload} /> : null}
      {data && !data.ready ? <NotYet title={`Your ${label.many.toLowerCase()} show here soon`} sub={`This list arrives with the next Pixora server update. You can already make a new ${label.one} and send it.`} /> : null}
      {data?.ready && rows.length === 0 ? (
        <Empty title={`No ${label.many.toLowerCase()} yet`} action={`Make a ${label.one}`} onAction={() => navigation.navigate("NewDocument", { kind })} />
      ) : null}
      {rows.map((d, i) => (
        <Row
          key={d.id}
          n={i + 1}
          title={d.title || `Untitled ${label.one}`}
          sub={`${d.clientName || "No client yet"} · ${docStatusLabel(d.status)}`}
          right={<Mono>{dateStamp(d.updatedAt)}</Mono>}
          last={i === rows.length - 1}
          onPress={() => navigation.navigate("DocumentDetail", { kind, id: d.id, doc: d })}
        />
      ))}
    </Screen>
  );
}
