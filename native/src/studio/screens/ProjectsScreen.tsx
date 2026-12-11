// Every job, with the stage it's at.
import { useMemo, useState } from "react";
import { View } from "react-native";
import { space } from "../../theme";
import { Empty, Field, Hero, Loading, Mono, Row, Screen, useLoad } from "../../ui";
import { dateStamp } from "../../lib/format";
import type { Project, Stage } from "../../api/studio";
import { api } from "../data";
import { ErrorNote, NotYet, TopBar, useReloadOnFocus, useStudioNav } from "../components";

async function load(): Promise<{ projects: Awaited<ReturnType<typeof api.projects>>; stages: Stage[] }> {
  const [projects, stages] = await Promise.all([api.projects(), api.stages().catch(() => [] as Stage[])]);
  return { projects, stages };
}

export default function ProjectsScreen() {
  const nav = useStudioNav();
  const [q, setQ] = useState("");
  const { data, error, loading, refreshing, refresh, reload } = useLoad(load, []);
  useReloadOnFocus(refresh);
  const stageLabel = useMemo(() => new Map((data?.stages ?? []).map((s) => [s.key, s.label])), [data]);
  const rows: Project[] = useMemo(() => {
    if (!data?.projects.ready) return [];
    const t = q.trim().toLowerCase();
    return data.projects.items.filter((p) => !t || p.name.toLowerCase().includes(t) || (p.clientName ?? "").toLowerCase().includes(t));
  }, [data, q]);

  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <TopBar title="Projects" />
      <Hero title="Projects" />
      {data?.projects.ready && data.projects.items.length > 6 ? (
        <View style={{ paddingHorizontal: space.xl }}>
          <Field label="Find a project" value={q} onChangeText={setQ} autoCorrect={false} placeholder="Project or client name" />
        </View>
      ) : null}
      {loading && !data ? <Loading label="Loading projects" /> : null}
      {error ? <ErrorNote message={error} onRetry={reload} /> : null}
      {data && !data.projects.ready ? <NotYet title="Your projects show here soon" sub="The project list arrives with the next Pixora server update." /> : null}
      {data?.projects.ready && rows.length === 0 ? <Empty title={q ? "No project matches" : "No projects yet"} sub={q ? undefined : "Projects start when a client books or accepts a quote."} /> : null}
      {rows.map((p, i) => (
        <Row
          key={p.id}
          n={i + 1}
          title={p.name}
          sub={`${p.clientName || "No client"} · ${stageLabel.get(p.stage) ?? p.stage}`}
          right={p.eventDate ? <Mono>{dateStamp(p.eventDate)}</Mono> : undefined}
          last={i === rows.length - 1}
          onPress={() => nav.navigate("ProjectDetail", { id: p.id, project: p })}
        />
      ))}
    </Screen>
  );
}
