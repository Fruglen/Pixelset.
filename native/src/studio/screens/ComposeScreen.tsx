// Write or reply to a client. Sent through Pixora so it lands in the studio
// inbox (POST /api/studio/messages/send). Always asks before sending.
import { useState } from "react";
import { KeyboardAvoidingView, Platform, View } from "react-native";
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { color, space } from "../../theme";
import { Button, Eyebrow, Field, Notice, Screen, T } from "../../ui";
import { api } from "../data";
import { TopBar, confirm, tell } from "../components";
import { EMAIL_RE } from "../logic";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "Compose">;

export default function ComposeScreen({ route, navigation }: Props) {
  const p = route.params ?? {};
  const [to, setTo] = useState(p.to ?? "");
  const [subject, setSubject] = useState(p.subject ?? "");
  const [body, setBody] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  async function send() {
    setErr(null);
    const e: Record<string, string> = {};
    if (!EMAIL_RE.test(to.trim())) e.to = "Enter your client's email address";
    if (!subject.trim()) e.subject = "Add a subject";
    if (!body.trim()) e.body = "Write your message";
    setErrors(e);
    if (Object.keys(e).length) return;
    const ok = await confirm("Send this email?", `To ${p.name ? `${p.name} (${to.trim()})` : to.trim()}: "${subject.trim()}"`, "Send");
    if (!ok) return;
    setBusy(true);
    try {
      const r = await api.sendMessage({ to, name: p.name, subject, body });
      tell(r.delivered ? "Sent" : "Saved in your inbox", r.delivered ? `Your email is on its way to ${to.trim()}.` : r.note || "Pixora saved it, but email sending isn't switched on for your account, so it wasn't delivered.");
      navigation.goBack();
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : "Couldn't send. Please try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <KeyboardAvoidingView style={{ flex: 1, backgroundColor: color.paper }} behavior={Platform.OS === "ios" ? "padding" : undefined}>
      <Screen edges={["top", "bottom"]}>
        <TopBar title={p.subject ? "Reply" : "New email"} />
        {err ? <Notice tone="error">{err}</Notice> : null}
        <View style={{ paddingHorizontal: space.xl, paddingTop: space.lg }}>
          <Field label="To" value={to} onChangeText={setTo} error={errors.to} autoCapitalize="none" autoCorrect={false} keyboardType="email-address" placeholder="client@example.com" />
          <Field label="Subject" value={subject} onChangeText={setSubject} error={errors.subject} autoCapitalize="sentences" />
          <Field label="Message" value={body} onChangeText={setBody} error={errors.body} multiline autoCapitalize="sentences" style={{ height: 200 }} />
          <Button label="Send" busy={busy} onPress={send} />
          {p.quote ? (
            <View style={{ marginTop: space.xl, paddingLeft: space.md, borderLeftWidth: 2, borderLeftColor: color.rule }}>
              <Eyebrow>{`${(p.name || "THEY").toUpperCase()} WROTE`}</Eyebrow>
              <T style={{ color: color.muted, fontSize: 14, marginTop: 4 }} numberOfLines={12}>{p.quote}</T>
            </View>
          ) : null}
        </View>
      </Screen>
    </KeyboardAvoidingView>
  );
}
