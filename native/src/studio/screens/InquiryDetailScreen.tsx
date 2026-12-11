// One request or lead: read it, reply, and for booking requests accept or decline.
import { useState } from "react";
import { View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Divider, Eyebrow, Field, Hero, Notice, Screen, T } from "../../ui";
import { ago, dateStamp, time } from "../../lib/format";
import { api } from "../data";
import { Facts, TopBar, confirm, studioStyles } from "../components";
import { isBookingRequest } from "../logic";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "InquiryDetail">;

export default function InquiryDetailScreen({ route, navigation }: Props) {
  const q = route.params.inquiry;
  const req = isBookingRequest(q);
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [answered, setAnswered] = useState<string | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const who = q.name || q.email || "them";

  async function decide(decision: "approve" | "decline") {
    if (!q.bookingId) return;
    const ok = await confirm(
      decision === "approve" ? "Accept this booking?" : "Decline this booking?",
      decision === "approve"
        ? `Pixora emails ${who} that it's confirmed, or asks them to finish anything still open (contract, questionnaire, deposit).`
        : `The time frees up and Pixora emails ${who} that you can't take it${message.trim() ? ", with your message" : ""}.`,
      decision === "approve" ? "Accept" : "Decline",
      decision === "decline"
    );
    if (!ok) return;
    setBusy(decision);
    setErr(null);
    try {
      const r = await api.decideBooking(q.bookingId, decision, message);
      setAnswered(`${decision === "approve" ? (r.status === "CONFIRMED" ? "Accepted and confirmed." : "Accepted. Waiting for the client to finish their steps.") : "Declined."} ${r.delivery || ""}`.trim());
    } catch (e) {
      setErr(e instanceof Error ? e.message : "That didn't work. Please try again.");
    } finally {
      setBusy(null);
    }
  }

  return (
    <Screen>
      <TopBar title={req ? "Booking request" : "Inquiry"} />
      <Hero eyebrow={req && q.startsAt ? `BOOKING REQUEST · ${dateStamp(q.startsAt).toUpperCase()} · ${time(q.startsAt)}` : `${req ? "BOOKING REQUEST" : "INQUIRY"} · ${ago(q.createdAt).toUpperCase()}`} title={q.name || q.email || "Someone"} />
      {answered ? <Notice tone="ok">{answered}</Notice> : null}
      {err ? <Notice tone="error">{err}</Notice> : null}
      <Facts rows={[["Email", q.email || "No email given"], ["Sent", `${dateStamp(q.createdAt)} · ${time(q.createdAt)}`]]} />
      <Divider />
      <View style={[studioStyles.pad, { paddingTop: space.lg }]}>
        <Eyebrow>THEIR MESSAGE</Eyebrow>
        <T style={{ marginTop: 8, lineHeight: 23 }}>{q.message || "No message."}</T>
      </View>

      {req && q.bookingId && !answered ? (
        <View style={[studioStyles.actions, { marginTop: space.xl }]}>
          <Eyebrow tone="pick">NEEDS YOUR ANSWER</Eyebrow>
          <Field label="Message to the client (optional)" value={message} onChangeText={setMessage} multiline placeholder="Added to the email Pixora sends" />
          <Button label="Accept booking" busy={busy === "approve"} disabled={!!busy} onPress={() => decide("approve")} />
          <Button kind="outline" label="Decline" busy={busy === "decline"} disabled={!!busy} onPress={() => decide("decline")} />
        </View>
      ) : null}

      <View style={studioStyles.actions}>
        {q.email ? (
          <Button
            kind={req && !answered ? "outline" : "solid"}
            label={`Reply to ${q.name || "them"}`}
            onPress={() => navigation.navigate("Compose", { to: q.email, name: q.name, subject: req ? "Your booking request" : "Thanks for getting in touch", quote: q.message })}
          />
        ) : (
          <T style={{ color: color.muted }}>They didn't leave an email, so you can't reply from Pixora.</T>
        )}
        {q.bookingId ? <Button kind="text" label="Open the booking" onPress={() => navigation.navigate("BookingDetail", { id: q.bookingId! })} /> : null}
      </View>
    </Screen>
  );
}
