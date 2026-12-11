// One session: who, what, when, where and what's paid. Accept or decline a
// request, take a payment, invoice it, message the client, or cancel.
import { useEffect, useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Divider, Eyebrow, Field, Hero, Loading, Notice, Pill, Screen, T, useLoad } from "../../ui";
import type { Booking, BookingDetail } from "../../api/studio";
import { dateStamp, money } from "../../lib/format";
import { ApiError } from "../../api/http";
import { api } from "../data";
import { ErrorNote, Facts, NotYet, TopBar, confirm, studioStyles, tell } from "../components";
import { bookingStatusLabel, paymentLabel, sessionLine } from "../logic";

function contractLabel(status: string): string {
  const st = status.toUpperCase();
  if (st === "SIGNED" || st === "COMPLETED") return "Signed";
  if (st === "SENT" || st === "VIEWED") return "Sent, not signed yet";
  if (st === "DRAFT") return "Draft, not sent";
  return status ? status.charAt(0) + status.slice(1).toLowerCase() : "";
}
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "BookingDetail">;

/** GET /api/v1/studio/bookings/{id}: the session plus its contract, project and invoices. */
async function findBooking(id: string): Promise<{ ready: boolean; booking: BookingDetail | null }> {
  try {
    const r = await api.booking(id);
    return r.ready ? { ready: true, booking: r.item } : { ready: false, booking: null };
  } catch (e) {
    if (e instanceof ApiError && e.status === 404) return { ready: true, booking: null };
    throw e;
  }
}

export default function BookingDetailScreen({ route, navigation }: Props) {
  const { id } = route.params;
  const found = useLoad(() => findBooking(id), [id]);
  const [booking, setBooking] = useState<Booking | BookingDetail | null>(route.params.booking ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState("");
  const [notes, setNotes] = useState(route.params.booking?.notes ?? "");
  const [done, setDone] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (found.data?.booking) {
      setBooking(found.data.booking);
      setNotes(found.data.booking.notes ?? "");
    }
  }, [found.data]);

  async function run(key: string, fn: () => Promise<string | void>) {
    setBusy(key);
    setErr(null);
    setDone(null);
    try {
      const msg = await fn();
      if (msg) setDone(msg);
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  if (!booking) {
    return (
      <Screen>
        <TopBar title="Booking" />
        {found.loading ? <Loading label="Finding the booking" /> : null}
        {found.error ? <ErrorNote message={found.error} onRetry={found.reload} /> : null}
        {found.data && !found.data.ready ? <NotYet title="Booking details show here soon" sub="Session details arrive with the next Pixora server update. Open Bookings in Pixora on the web for now." /> : null}
        {found.data?.ready && !found.data.booking ? <Notice>That booking isn't there any more. It may have been deleted.</Notice> : null}
      </Screen>
    );
  }

  const b = booking;
  const detail = "invoices" in b ? (b as BookingDetail) : null;
  const request = b.approvalState !== "APPROVED" && b.approvalState !== "DECLINED" && (!!b.needsApproval || b.status === "PENDING");
  const live = b.status !== "CANCELLED" && b.status !== "COMPLETED";
  const owed = Math.max(0, b.totalCents - b.paidCents);
  const ended = new Date(b.endsAt).getTime() < Date.now();
  const who = b.clientName || "your client";

  const decide = (decision: "approve" | "decline") =>
    run(decision, async () => {
      const ok = await confirm(
        decision === "approve" ? "Accept this booking?" : "Decline this booking?",
        decision === "approve"
          ? `Pixora emails ${who} that it's confirmed, or asks them to finish any contract, questionnaire or deposit still open.`
          : `The time frees up and Pixora emails ${who} that you can't take it${message.trim() ? ", with your message" : ""}.`,
        decision === "approve" ? "Accept" : "Decline",
        decision === "decline"
      );
      if (!ok) return;
      const r = await api.decideBooking(b.id, decision, message);
      setBooking({ ...b, status: r.status, needsApproval: false, approvalState: decision === "approve" ? "APPROVED" : "DECLINED" });
      setMessage("");
      return decision === "approve" ? `Accepted. ${r.delivery || ""}`.trim() : `Declined. ${r.delivery || ""}`.trim();
    });

  return (
    <Screen>
      <TopBar title="Booking" />
      <Hero eyebrow={bookingStatusLabel(b.status).toUpperCase()} title={b.clientName || b.title} sub={b.sessionTypeName || b.title} />
      {done ? <Notice tone="ok">{done}</Notice> : null}
      {err ? <Notice tone="error">{err}</Notice> : null}

      <Facts
        rows={[
          ["When", sessionLine(b)],
          ["Where", b.location || "No place set"],
          ["Client", b.clientEmail ? `${b.clientName || ""}${b.clientName ? "\n" : ""}${b.clientEmail}` : b.clientName || "No client"],
          ["Payment", <View key="p" style={{ gap: 6 }}><T>{paymentLabel(b)}</T>{owed > 0 && live ? <Pill label="Balance due" tone="pick" /> : null}</View>],
        ]}
      />
      <Divider />

      {detail && (detail.contract || detail.project || detail.invoices.length || detail.addOns.length) ? (
        <>
          <Facts
            rows={[
              ["Extras", detail.addOns.map((a) => `${a.name} (${money(a.priceCents)})`).join("\n")],
              ["Contract", detail.contract ? `${detail.contract.title}\n${detail.contract.signedAt ? `Signed ${dateStamp(detail.contract.signedAt)}` : contractLabel(detail.contract.status)}` : ""],
              ["Project", detail.project ? detail.project.name : ""],
            ]}
          />
          {detail.invoices.length ? (
            <View style={studioStyles.actions}>
              <Eyebrow>INVOICES</Eyebrow>
              {detail.invoices.map((inv) => (
                <Button
                  key={inv.id}
                  kind="outline"
                  label={`${inv.number ? `Invoice ${inv.number}` : "Invoice"} · ${inv.dueCents > 0 ? `${money(inv.dueCents)} owed` : inv.status === "PAID" ? "paid" : money(inv.totalCents)}`}
                  onPress={() => navigation.navigate("InvoiceDetail", { id: inv.id, invoice: inv })}
                />
              ))}
            </View>
          ) : null}
          <Divider />
        </>
      ) : null}

      {request ? (
        <View style={studioStyles.actions}>
          <Eyebrow tone="pick">THIS IS A REQUEST · IT NEEDS YOUR ANSWER</Eyebrow>
          <Field label="Message to the client (optional)" value={message} onChangeText={setMessage} multiline placeholder="Added to the email Pixora sends" />
          <Button label="Accept booking" busy={busy === "approve"} disabled={!!busy} onPress={() => decide("approve")} />
          <Button kind="outline" label="Decline" busy={busy === "decline"} disabled={!!busy} onPress={() => decide("decline")} />
        </View>
      ) : null}

      <View style={studioStyles.actions}>
        {live && owed > 0 ? <Button label="Take a payment" onPress={() => navigation.navigate("TakePayment", { bookingId: b.id, label: `${b.title}${b.clientName ? `, ${b.clientName}` : ""}`, dueCents: owed })} /> : null}
        {b.clientEmail ? <Button kind="outline" label={`Email ${b.clientName || "client"}`} onPress={() => navigation.navigate("Compose", { to: b.clientEmail, name: b.clientName, subject: `About your ${b.sessionTypeName || b.title}` })} /> : null}
        <Button kind="outline" label="Make an invoice" onPress={() => navigation.navigate("NewInvoice", { bookingId: b.id, title: b.title, clientName: b.clientName })} />
        {b.status === "CONFIRMED" && ended ? (
          <Button
            kind="outline"
            label="Mark as done"
            busy={busy === "complete"}
            disabled={!!busy}
            onPress={() => run("complete", async () => {
              await api.completeBooking(b.id);
              setBooking({ ...b, status: "COMPLETED" });
              return "Marked as done.";
            })}
          />
        ) : null}
      </View>

      <View style={[studioStyles.pad, { marginTop: space.xl }]}>
        <Field label="Private notes" value={notes} onChangeText={setNotes} multiline placeholder="Only you see these" />
        <Button
          kind="outline"
          small
          label="Save notes"
          busy={busy === "notes"}
          disabled={!!busy || notes === (b.notes ?? "")}
          onPress={() => run("notes", async () => {
            await api.saveBookingNotes(b.id, notes);
            setBooking({ ...b, notes });
            return "Notes saved.";
          })}
        />
      </View>

      {live ? (
        <View style={[studioStyles.pad, { marginTop: space.xl }]}>
          <Eyebrow>TO MOVE IT TO ANOTHER TIME</Eyebrow>
          <T style={{ color: color.muted, fontSize: 14, marginTop: 6 }}>
            Moving a session isn't in the phone app yet. Your client can pick a new time from the link in their booking email, or you can move it in Pixora on the web.
          </T>
          <Button
            kind="danger"
            label="Cancel this session"
            style={{ marginTop: space.lg }}
            busy={busy === "cancel"}
            disabled={!!busy}
            onPress={() => run("cancel", async () => {
              const ok = await confirm("Cancel this session?", `The time frees up and your calendar updates. Pixora doesn't email ${who} about it, so send them a message too.`, "Cancel session", true);
              if (!ok) return;
              await api.cancelBooking(b.id);
              setBooking({ ...b, status: "CANCELLED" });
              if (b.clientEmail) tell("Session cancelled", `Remember to let ${who} know.`);
              return "Session cancelled.";
            })}
          />
        </View>
      ) : null}
    </Screen>
  );
}
