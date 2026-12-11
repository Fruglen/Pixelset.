// MORE: everything that isn't a daily tab.
import { Linking, View } from "react-native";
import { color, space } from "../../theme";
import { Button, Hero, Mono, Row, Screen, SectionHead, T } from "../../ui";
import { apiBase } from "../data";
import { tell, useStudioNav } from "../components";
import { useSession } from "../session";

export default function MoreScreen() {
  const nav = useStudioNav();
  const { email } = useSession();
  const openWeb = () =>
    Linking.openURL(`${apiBase}/studio`).catch(() => tell("Couldn't open the browser", `Open ${apiBase}/studio on this phone or a computer.`));

  return (
    <Screen>
      <Hero title="More" sub={email ? <Mono>{email.toUpperCase()}</Mono> : undefined} />
      <SectionHead>CLIENT PAPERWORK</SectionHead>
      <Row n={1} title="Contracts" sub="Make, edit and send for signing" onPress={() => nav.navigate("Documents", { kind: "contract" })} />
      <Row n={2} title="Quotes" sub="Prices for a client to accept" onPress={() => nav.navigate("Documents", { kind: "quote" })} />
      <Row n={3} title="Questionnaires" sub="Questions before the shoot" onPress={() => nav.navigate("Documents", { kind: "questionnaire" })} last />
      <SectionHead>PEOPLE AND WORK</SectionHead>
      <Row n={4} title="Booking requests" sub="New inquiries to answer" onPress={() => nav.navigate("Inquiries")} />
      <Row n={5} title="Projects" sub="Each job and the stage it's at" onPress={() => nav.navigate("Projects")} />
      <Row n={6} title="Contacts" sub="Call, email, keep notes" onPress={() => nav.navigate("Contacts")} last />
      <SectionHead>YOU</SectionHead>
      <Row n={7} title="Settings" sub="Account, alerts, Tap to Pay, sign out" onPress={() => nav.navigate("Settings")} last />
      <View style={{ padding: space.xl }}>
        <T style={{ color: color.muted, fontSize: 14, marginBottom: space.md }}>
          Galleries, your website, templates and reports live in Pixora on the web.
        </T>
        <Button kind="outline" label="Open Pixora on the web" onPress={openWeb} />
      </View>
    </Screen>
  );
}
