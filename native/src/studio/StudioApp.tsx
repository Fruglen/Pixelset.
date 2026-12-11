// Pixora Studio, the photographer's phone app: sign-in gate, tabs
// (HOME, BOOKINGS, INBOX, MONEY, MORE) and the screens behind them.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { View } from "react-native";
import { NavigationContainer, DefaultTheme, createNavigationContainerRef } from "@react-navigation/native";
import { createNativeStackNavigator } from "@react-navigation/native-stack";
import { createBottomTabNavigator } from "@react-navigation/bottom-tabs";
import { color, space } from "../theme";
import { Button, Eyebrow, Loading, Notice, Screen, Title } from "../ui";
import { api, onSignedOut, savedEmail } from "./data";
import { SessionContext } from "./session";
import { StudioTabBar, goTo, type Nav } from "./components";
import { hrefToRoute } from "./logic";
import type { RootStackParamList, TabParamList } from "./nav";
import { turnOffAlerts, useAlertTaps } from "./push";
import { TapToPayProvider } from "./tap-to-pay/TapToPayProvider";
import SignInScreen from "./screens/SignInScreen";
import HomeScreen from "./screens/HomeScreen";
import BookingsScreen from "./screens/BookingsScreen";
import BookingDetailScreen from "./screens/BookingDetailScreen";
import NewBookingScreen from "./screens/NewBookingScreen";
import InquiriesScreen from "./screens/InquiriesScreen";
import InquiryDetailScreen from "./screens/InquiryDetailScreen";
import MoneyScreen from "./screens/MoneyScreen";
import InvoiceDetailScreen from "./screens/InvoiceDetailScreen";
import NewInvoiceScreen from "./screens/NewInvoiceScreen";
import CashPaymentScreen from "./screens/CashPaymentScreen";
import InboxScreen from "./screens/InboxScreen";
import ThreadScreen from "./screens/ThreadScreen";
import ComposeScreen from "./screens/ComposeScreen";
import MoreScreen from "./screens/MoreScreen";
import DocumentsScreen from "./screens/DocumentsScreen";
import DocumentDetailScreen from "./screens/DocumentDetailScreen";
import NewDocumentScreen from "./screens/NewDocumentScreen";
import ProjectsScreen from "./screens/ProjectsScreen";
import ProjectDetailScreen from "./screens/ProjectDetailScreen";
import ContactsScreen from "./screens/ContactsScreen";
import ContactDetailScreen from "./screens/ContactDetailScreen";
import SettingsScreen from "./screens/SettingsScreen";
import TakePaymentScreen from "./tap-to-pay/TakePaymentScreen";
import TapToPaySetupScreen from "./tap-to-pay/TapToPaySetupScreen";

const Stack = createNativeStackNavigator<RootStackParamList>();
const Tab = createBottomTabNavigator<TabParamList>();
const navRef = createNavigationContainerRef<RootStackParamList>();

const theme = { ...DefaultTheme, colors: { ...DefaultTheme.colors, background: color.paper, card: color.paper, primary: color.ink, text: color.ink, border: color.rule } };

function Tabs() {
  return (
    <Tab.Navigator screenOptions={{ headerShown: false }} tabBar={(p) => <StudioTabBar {...p} />}>
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Bookings" component={BookingsScreen} />
      <Tab.Screen name="Inbox" component={InboxScreen} />
      <Tab.Screen name="Money" component={MoneyScreen} />
      <Tab.Screen name="More" component={MoreScreen} />
    </Tab.Navigator>
  );
}

type Gate = "checking" | "out" | "in" | "offline";

export default function StudioApp() {
  const [gate, setGate] = useState<Gate>("checking");
  const [email, setEmail] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [offlineMsg, setOfflineMsg] = useState("");
  const [navReady, setNavReady] = useState(false);
  const pendingHref = useRef<string | null>(null);

  const check = useCallback(async () => {
    setGate("checking");
    setEmail(await savedEmail());
    try {
      setGate((await api.isSignedIn()) ? "in" : "out");
    } catch (e) {
      setOfflineMsg(e instanceof Error ? e.message : "Can't reach Pixora.");
      setGate("offline");
    }
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  // Any 401 from the server: the session ended (expired, or signed out on the web).
  useEffect(
    () =>
      onSignedOut(() => {
        setGate((g) => {
          if (g === "in") setNotice("Your session ended. Please sign in again.");
          return g === "in" ? "out" : g;
        });
      }),
    []
  );

  const signOut = useCallback(async () => {
    await turnOffAlerts(); // stop alerts to this phone before the session goes
    await api.signOut();
    setNotice(null);
    setGate("out");
  }, []);

  const openHref = useCallback((href: string) => {
    if (!navRef.isReady()) {
      pendingHref.current = href;
      return;
    }
    const route = hrefToRoute(href) ?? { name: "Tabs" as const, params: { screen: "Home" as const } };
    goTo(navRef as unknown as Nav, route);
  }, []);

  useAlertTaps(openHref, gate === "in");

  useEffect(() => {
    if (navReady && pendingHref.current) {
      const h = pendingHref.current;
      pendingHref.current = null;
      openHref(h);
    }
  }, [navReady, openHref]);

  const session = useMemo(() => ({ email, signOut }), [email, signOut]);

  if (gate === "checking") {
    return (
      <View style={{ flex: 1, backgroundColor: color.paper, justifyContent: "center" }}>
        <Loading label="Opening your studio" />
      </View>
    );
  }
  if (gate === "offline") {
    return (
      <Screen edges={["top", "bottom"]}>
        <View style={{ paddingHorizontal: space.xl, paddingTop: 48 }}>
          <Eyebrow>PIXORA STUDIO</Eyebrow>
          <Title style={{ marginTop: 8 }}>You're offline</Title>
        </View>
        <Notice tone="error">{offlineMsg}</Notice>
        <View style={{ paddingHorizontal: space.xl }}>
          <Button label="Try again" onPress={check} />
        </View>
      </Screen>
    );
  }
  if (gate === "out") {
    return (
      <SignInScreen
        notice={notice}
        onSignedIn={(e) => {
          setEmail(e);
          setNotice(null);
          setGate("in");
        }}
      />
    );
  }
  return (
    <SessionContext.Provider value={session}>
      <TapToPayProvider>
        <NavigationContainer ref={navRef} theme={theme} onReady={() => setNavReady(true)}>
          <Stack.Navigator screenOptions={{ headerShown: false, contentStyle: { backgroundColor: color.paper } }}>
            <Stack.Screen name="Tabs" component={Tabs} />
            <Stack.Screen name="BookingDetail" component={BookingDetailScreen} />
            <Stack.Screen name="NewBooking" component={NewBookingScreen} />
            <Stack.Screen name="Inquiries" component={InquiriesScreen} />
            <Stack.Screen name="InquiryDetail" component={InquiryDetailScreen} />
            <Stack.Screen name="InvoiceDetail" component={InvoiceDetailScreen} />
            <Stack.Screen name="NewInvoice" component={NewInvoiceScreen} />
            <Stack.Screen name="CashPayment" component={CashPaymentScreen} />
            <Stack.Screen name="TakePayment" component={TakePaymentScreen} />
            <Stack.Screen name="TapToPaySetup" component={TapToPaySetupScreen} />
            <Stack.Screen name="Thread" component={ThreadScreen} />
            <Stack.Screen name="Compose" component={ComposeScreen} options={{ presentation: "modal" }} />
            <Stack.Screen name="Documents" component={DocumentsScreen} />
            <Stack.Screen name="DocumentDetail" component={DocumentDetailScreen} />
            <Stack.Screen name="NewDocument" component={NewDocumentScreen} />
            <Stack.Screen name="Projects" component={ProjectsScreen} />
            <Stack.Screen name="ProjectDetail" component={ProjectDetailScreen} />
            <Stack.Screen name="Contacts" component={ContactsScreen} />
            <Stack.Screen name="ContactDetail" component={ContactDetailScreen} />
            <Stack.Screen name="Settings" component={SettingsScreen} />
          </Stack.Navigator>
        </NavigationContainer>
      </TapToPayProvider>
    </SessionContext.Provider>
  );
}
