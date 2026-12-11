// Booking requests and contact-form leads, newest first.
import type { NativeStackScreenProps } from "@react-navigation/native-stack";
import { Empty, Hero, Loading, Pill, Row, Screen, useLoad } from "../../ui";
import { ago, dateStamp, time } from "../../lib/format";
import { api } from "../data";
import { ErrorNote, NotYet, TopBar, useReloadOnFocus } from "../components";
import { isBookingRequest } from "../logic";
import type { RootStackParamList } from "../nav";

type Props = NativeStackScreenProps<RootStackParamList, "Inquiries">;

export default function InquiriesScreen({ navigation }: Props) {
  const { data, error, loading, refreshing, refresh, reload } = useLoad(() => api.inquiries(), []);
  useReloadOnFocus(refresh);
  const rows = data?.ready ? [...data.items].sort((a, b) => b.createdAt.localeCompare(a.createdAt)) : [];
  return (
    <Screen refreshing={refreshing} onRefresh={refresh}>
      <TopBar title="Bookings" />
      <Hero title="Requests" sub="Booking requests waiting for your answer, and messages from your contact forms." />
      {loading && !data ? <Loading label="Loading requests" /> : null}
      {error ? <ErrorNote message={error} onRetry={reload} /> : null}
      {data && !data.ready ? <NotYet title="Requests show here soon" sub="Booking requests and inquiries arrive with the next Pixora server update. They're in your Pixora inbox on the web meanwhile." /> : null}
      {data?.ready && rows.length === 0 ? <Empty title="No requests right now" sub="New booking requests and contact form messages show up here." /> : null}
      {rows.map((q, i) => {
        const req = isBookingRequest(q);
        return (
          <Row
            key={q.id}
            n={i + 1}
            tone={req ? "pick" : undefined}
            title={q.name || q.email || "Someone"}
            sub={`${req && q.startsAt ? `Wants ${dateStamp(q.startsAt)}, ${time(q.startsAt)}` : `${req ? "Booking request" : "Inquiry"} · ${ago(q.createdAt)}`}${q.message ? ` · ${q.message}` : ""}`}
            last={i === rows.length - 1}
            onPress={() => navigation.navigate("InquiryDetail", { inquiry: q })}
            right={<Pill label={req ? "Request" : "Lead"} tone={req ? "pick" : "muted"} />}
          />
        );
      })}
    </Screen>
  );
}
