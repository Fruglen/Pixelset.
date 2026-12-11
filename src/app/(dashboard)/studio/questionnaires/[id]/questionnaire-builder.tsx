"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QuestionFieldsEditor } from "@/components/question-fields-editor";
import { formatAnswer, isAnswerable, type QuestionField } from "@/lib/form-fields";
import { PublicLinkCard } from "./public-link-card";

type Field = QuestionField;

export function QuestionnaireBuilder({
  questionnaire,
  sessionTypes,
  responses,
  contacts,
  requests,
  publicLink,
}: {
  questionnaire: { id: string; name: string; fields: Field[]; kind: string; afterDelivery: boolean };
  contacts: { id: string; name: string; email: string }[];
  requests: { id: string; name: string; email: string; token: string; reason: string; sentAt: string; completedAt: string; started?: boolean }[];
  sessionTypes: { id: string; name: string }[];
  publicLink: { token: string; active: boolean; title: string; submissions: number } | null;
  responses: {
    id: string;
    name: string;
    email: string;
    bookingTitle: string;
    createdAt: string;
    answers: Record<string, string>;
    testimonial: boolean;
    draft?: boolean;
    viaLink?: boolean;
  }[];
}) {
  const router = useRouter();
  const [name, setName] = useState(questionnaire.name);
  const [fields, setFields] = useState<Field[]>(questionnaire.fields);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [openResponse, setOpenResponse] = useState("");
  const [kind, setKind] = useState(questionnaire.kind);
  const [sendTo, setSendTo] = useState("");
  const [sendMsg, setSendMsg] = useState("");

  async function patchQ(data: Record<string, unknown>) {
    await fetch(`/api/studio/questionnaires/${questionnaire.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(data),
    });
    router.refresh();
  }

  async function sendNow() {
    setSendMsg("");
    const res = await fetch(`/api/studio/questionnaires/${questionnaire.id}/send`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ contactId: sendTo }),
    });
    const out = await res.json().catch(() => ({}));
    setSendMsg(res.ok ? `Sent. ${out.delivery}` : out.error ?? "Could not send");
    if (res.ok) router.refresh();
  }

  async function save() {
    setBusy(true);
    const res = await fetch(`/api/studio/questionnaires/${questionnaire.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ name, fields, kind }),
    });
    setBusy(false);
    if (res.ok) {
      setMsg("Saved");
      setTimeout(() => setMsg(""), 2000);
      router.refresh();
    }
  }

  const fieldById = new Map(questionnaire.fields.map((f) => [f.id, f]));
  // Answers in question order, then any answers to questions removed since.
  const orderedAnswers = (answers: Record<string, string>) => [
    ...questionnaire.fields.filter((f) => isAnswerable(f) && answers[f.id]).map((f) => [f.id, answers[f.id]] as const),
    ...Object.entries(answers).filter(([k]) => !fieldById.has(k)),
  ];

  return (
    <div className="space-y-6 max-w-3xl">
      <div className="flex items-center justify-between gap-3">
        <Link href="/studio/questionnaires" className="text-sm text-neutral-500 hover:text-neutral-900">
          ← Questionnaires
        </Link>
        <div className="flex items-center gap-2">
          {msg ? <span className="text-sm text-emerald-600">{msg}</span> : null}
          <button className="btn-primary" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save"}
          </button>
        </div>
      </div>

      <section className="card p-5 space-y-4">
        <div>
          <label className="label">Name</label>
          <input className="input max-w-md" value={name} onChange={(e) => setName(e.target.value)} />
        </div>
        {sessionTypes.length ? (
          <p className="text-xs text-neutral-500">
            Attached to:{" "}
            {sessionTypes.map((t, i) => (
              <span key={t.id}>
                {i > 0 ? ", " : ""}
                <Link className="underline" href={`/studio/sessions/${t.id}`}>
                  {t.name}
                </Link>
              </span>
            ))}
          </p>
        ) : (
          <p className="text-xs text-neutral-400">Not attached to any session type yet.</p>
        )}
      </section>

      <section className="card p-5 space-y-3">
        <h2 className="font-display text-lg">Type</h2>
        <div className="flex flex-wrap gap-5 text-sm">
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="radio" checked={kind === "STANDARD"} onChange={() => setKind("STANDARD")} />
            Standard questionnaire
          </label>
          <label className="flex items-center gap-2 cursor-pointer">
            <input type="radio" checked={kind === "FEEDBACK"} onChange={() => setKind("FEEDBACK")} />
            Feedback and testimonial
          </label>
        </div>
        {kind === "FEEDBACK" ? (
          <label className="flex items-start gap-2 text-sm cursor-pointer">
            <input
              type="checkbox"
              className="mt-0.5"
              checked={questionnaire.afterDelivery}
              onChange={(e) => patchQ({ kind: "FEEDBACK", useAfterDelivery: e.target.checked })}
            />
            <span>
              Send automatically after delivery
              <span className="block text-xs text-neutral-500">
                Emailed to the client once when their project card moves to Delivered on the Projects board. Clients can tick a box
                to let you share their answers as a testimonial.
              </span>
            </span>
          </label>
        ) : null}
      </section>

      <section className="card p-5 space-y-3">
        <h2 className="font-display text-lg">Send to a client</h2>
        <div className="flex flex-wrap items-center gap-2">
          <select className="input max-w-xs" value={sendTo} onChange={(e) => setSendTo(e.target.value)}>
            <option value="">Choose a contact…</option>
            {contacts.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name} ({c.email})
              </option>
            ))}
          </select>
          <button className="btn-secondary" disabled={!sendTo} onClick={sendNow}>
            Send link
          </button>
        </div>
        {sendMsg ? <p className="text-xs text-neutral-500">{sendMsg}</p> : null}
        {requests.length ? (
          <ul className="text-sm divide-y divide-neutral-100 border border-neutral-100 rounded-md">
            {requests.map((r) => (
              <li key={r.id} className="px-3 py-2 flex items-center justify-between gap-3">
                <span>
                  {r.name || r.email}
                  <span className="text-xs text-neutral-400">
                    {" "}
                    · sent {new Date(r.sentAt).toLocaleDateString("en-US", { month: "short", day: "numeric" })}
                    {r.reason === "DELIVERY" ? " after delivery" : ""}
                  </span>
                </span>
                <span className="flex items-center gap-3 text-xs">
                  <span className={r.completedAt ? "text-emerald-600" : "text-amber-600"}>
                    {r.completedAt ? "Completed" : r.started ? "Started, draft saved" : "Not completed"}
                  </span>
                  <a className="underline text-neutral-500" href={`/questionnaire/${r.token}`} target="_blank" rel="noreferrer">
                    Link
                  </a>
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="text-xs text-neutral-400">Sent links are tracked here, the Questionnaire reminder automation nudges unfinished ones.</p>
        )}
      </section>

      <PublicLinkCard questionnaireId={questionnaire.id} initial={publicLink} />

      <section className="card p-5 space-y-3">
        <h2 className="font-display text-lg">Questions</h2>
        <p className="text-xs text-neutral-500">
          The same questions show on booking pages, sent links and the public link. Required questions are checked before answers are accepted.
        </p>
        <QuestionFieldsEditor fields={fields} onChange={setFields} />
        <div className="flex justify-end">
          <button className="btn-primary min-h-[44px]" disabled={busy} onClick={save}>
            {busy ? "Saving…" : "Save questions"}
          </button>
        </div>
      </section>

      <section className="card p-5">
        <h2 className="font-display text-lg mb-3">Responses ({responses.length})</h2>
        {responses.length === 0 ? (
          <p className="text-sm text-neutral-500">No responses yet, they arrive with bookings and sent links.</p>
        ) : (
          <div className="divide-y divide-neutral-100">
            {responses.map((r) => (
              <div key={r.id} className="py-3">
                <button
                  className="w-full min-h-[44px] flex items-center justify-between gap-3 text-left"
                  onClick={() => setOpenResponse(openResponse === r.id ? "" : r.id)}
                >
                  <span className="text-sm font-medium">
                    {r.name || r.email || "Anonymous"}
                    {r.bookingTitle ? <span className="text-neutral-500 font-normal"> · {r.bookingTitle}</span> : null}
                    {r.testimonial ? <span className="ml-2 text-[10px] bg-emerald-100 text-emerald-700 rounded-full px-2 py-0.5">Testimonial OK</span> : null}
                    {r.draft ? <span className="ml-2 text-[10px] bg-amber-100 text-amber-700 rounded-full px-2 py-0.5">Draft, not submitted</span> : null}
                    {r.viaLink ? <span className="ml-2 text-[10px] bg-blue-100 text-blue-700 rounded-full px-2 py-0.5">Public link</span> : null}
                  </span>
                  <span className="text-xs text-neutral-400">
                    {new Date(r.createdAt).toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric" })}{" "}
                    {openResponse === r.id ? "▴" : "▾"}
                  </span>
                </button>
                {openResponse === r.id ? (
                  <dl className="mt-2 space-y-1.5 text-sm bg-neutral-50 rounded-md p-3">
                    {orderedAnswers(r.answers).map(([fid, v]) => {
                      const field = fieldById.get(fid);
                      return (
                        <div key={fid}>
                          <dt className="text-xs text-neutral-500">{field?.label ?? "Removed question"}</dt>
                          <dd className="whitespace-pre-wrap">{field ? formatAnswer(field, v) : v}</dd>
                        </div>
                      );
                    })}
                    {Object.keys(r.answers).length === 0 ? (
                      <p className="text-xs text-neutral-400">No answers recorded.</p>
                    ) : null}
                  </dl>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}
