// One project: move it to another stage and keep private notes.
import { useEffect, useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Divider, Eyebrow, Field, Hero, Loading, Notice, Screen, SectionHead, T, useLoad } from "../../ui";
import { dateStamp } from "../../lib/format";
import type { Project, Stage } from "../../api/studio";
import { api } from "../data";
import { Chips, ErrorNote, Facts, NotYet, TopBar, confirm, studioStyles } from "../components";
import { appendNote, notesList } from "../logic";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "ProjectDetail">;

async function load(id: string) {
  const [one, stages] = await Promise.all([api.project(id), api.stages().catch(() => [] as Stage[])]);
  return { one, stages };
}

export default function ProjectDetailScreen({ route }: Props) {
  const { id } = route.params;
  const { data, error, loading, reload } = useLoad(() => load(id), [id]);
  const [project, setProject] = useState<Project | null>(route.params.project ?? null);
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  useEffect(() => {
    if (data?.one.ready) setProject(data.one.item);
  }, [data]);

  // Notes are one text on the server. The app only adds to it once it has
  // read the full text, so nothing written on the web is lost.
  // The server has no notes read for one project yet, so the phone only shows
  // and edits notes once it really has them; this way nothing written on the
  // web is ever overwritten.
  const notesKnown = !!data?.one.ready && data.one.item.notes !== undefined;
  const stages = [...(data?.stages ?? [])].sort((a, b) => a.order - b.order);

  if (!project) {
    return (
      <Screen>
        <TopBar title="Project" />
        {loading ? <Loading label="Loading project" /> : null}
        {error ? <ErrorNote message={error} onRetry={reload} /> : null}
        {data && !data.one.ready ? <NotYet title="Projects show here soon" sub="Project details arrive with the next Pixora server update." /> : null}
      </Screen>
    );
  }
  const p = project;

  async function moveTo(stage: string) {
    if (stage === p.stage) return;
    const label = stages.find((s) => s.key === stage)?.label ?? stage;
    if (stage === "DELIVERED") {
      const ok = await confirm(`Move to ${label}?`, "If you've set a feedback questionnaire to go out after delivery, Pixora emails it to the client now.", "Move");
      if (!ok) return;
    }
    setBusy("stage");
    setErr(null);
    setDone(null);
    try {
      const r = await api.setProjectStage(p.id, stage);
      setProject({ ...p, stage });
      setDone(r.feedback ? `Moved to ${label}. ${r.feedback}.` : `Moved to ${label}.`);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't move it. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  async function addNote() {
    if (!note.trim()) return;
    setBusy("note");
    setErr(null);
    setDone(null);
    try {
      const text = appendNote(p.notes, note);
      await api.saveProjectNotes(p.id, text);
      setProject({ ...p, notes: text });
      setNote("");
      setDone("Note added.");
    } catch (e) {
      setErr(e instanceof Error ? e.message : "Couldn't save the note. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  const notes = notesList(p.notes);
  const stageLabel = stages.find((s) => s.key === p.stage)?.label ?? p.stage;

  return (
    <Screen>
      <TopBar title="Project" />
      <Hero eyebrow={stageLabel.toUpperCase()} title={p.name} sub={p.clientName || undefined} />
      <Facts rows={[["Client", p.clientName || "No client"], ["Date", p.eventDate ? dateStamp(p.eventDate) : null], ["Stage", stageLabel]]} />
      {err ? <Notice tone="error">{err}</Notice> : null}
      {done ? <Notice tone="ok">{done}</Notice> : null}
      {loading && !data ? <Loading label="Loading stages" /> : null}
      {error ? <ErrorNote message={error} onRetry={reload} /> : null}

      <SectionHead>STAGE</SectionHead>
      <View style={studioStyles.pad}>
        {stages.length ? (
          busy === "stage" ? <Loading label="Moving" /> : <Chips label="Project stage" value={p.stage} onChange={moveTo} items={stages.map((s) => ({ key: s.key, label: s.label }))} />
        ) : data ? (
          <T style={{ color: color.muted }}>Couldn't load your stages. Pull down to try again.</T>
        ) : null}
      </View>

      <SectionHead>PRIVATE NOTES</SectionHead>
      <View style={studioStyles.pad}>
        {notes.length === 0 ? <T style={{ color: color.muted, marginBottom: space.md }}>{notesKnown ? "No notes yet." : "Notes for this project are in Pixora on the web."}</T> : null}
        {notes.map((n, i) => (
          <View key={i}>
            {i > 0 ? <Divider /> : null}
            <T style={{ paddingVertical: space.md }}>{n}</T>
          </View>
        ))}
        {notesKnown ? (
          <>
            <Field label="Add a note" value={note} onChangeText={setNote} multiline style={{ height: 96 }} hint="Only you see this." />
            <Button kind="outline" label="Save note" busy={busy === "note"} disabled={!note.trim()} onPress={addNote} />
          </>
        ) : data && !data.one.ready ? (
          <>
            <Eyebrow>NOTES</Eyebrow>
            <T style={{ color: color.muted, fontSize: 14 }}>Adding notes from the phone arrives with the next Pixora server update, so nothing you wrote on the web is overwritten.</T>
          </>
        ) : null}
      </View>
    </Screen>
  );
}
