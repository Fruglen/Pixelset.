// Wraps the signed-in app in Stripe Terminal's provider, but only when the
// native module is really there. In Expo Go, on the web, or if the provider
// fails to start, the rest of the app keeps running and Tap to Pay explains
// where it works.
import React, { createContext, useContext } from "react";
import { NativeModules, Platform } from "react-native";
import { api } from "../data";

export const NOT_INSTALLED = "Tap to Pay works in the installed Pixora Studio app.";

type Ctx = { available: boolean; reason: string | null };
const TapCtx = createContext<Ctx>({ available: false, reason: NOT_INSTALLED });
export const useTapToPayAvailability = () => useContext(TapCtx);

let lastMode: "test" | "live" | null = null;
/** "test" when Pixora's Stripe keys are test keys (then the phone uses Stripe's simulated reader). */
export const terminalMode = () => lastMode;

/** Stripe asks for a short-lived connection token from Pixora (POST /api/v1/terminal/connection-token). */
async function tokenProvider(): Promise<string> {
  const r = await api.terminalConnectionToken();
  lastMode = r.mode;
  return r.secret;
}

function nativeModulePresent(): boolean {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return false;
  return !!(NativeModules as Record<string, unknown>).StripeTerminalReactNative;
}

class Boundary extends React.Component<{ children: React.ReactNode; fallback: React.ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() {
    return { failed: true };
  }
  componentDidCatch() {
    // Tap to Pay couldn't start; the fallback keeps the app usable.
  }
  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

export function TapToPayProvider({ children }: { children: React.ReactElement }) {
  const off = <TapCtx.Provider value={{ available: false, reason: NOT_INSTALLED }}>{children}</TapCtx.Provider>;
  if (!nativeModulePresent()) return off;
  let Provider: typeof import("@stripe/stripe-terminal-react-native").StripeTerminalProvider;
  try {
    // Loaded here so a build without the native module never evaluates it.
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    Provider = (require("@stripe/stripe-terminal-react-native") as typeof import("@stripe/stripe-terminal-react-native")).StripeTerminalProvider;
  } catch {
    return off;
  }
  return (
    <Boundary fallback={<TapCtx.Provider value={{ available: false, reason: "Tap to Pay couldn't start on this phone. Restart the app and try again." }}>{children}</TapCtx.Provider>}>
      <Provider tokenProvider={tokenProvider} localeConfig={{ type: "cardLanguagePreferenceIfAvailable" }} logLevel="none">
        <TapCtx.Provider value={{ available: true, reason: null }}>{children}</TapCtx.Provider>
      </Provider>
    </Boundary>
  );
}
