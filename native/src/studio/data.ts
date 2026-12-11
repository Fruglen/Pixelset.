// The one studio API instance the app uses, plus the small bits of device
// storage it needs. The password is never stored: signing in trades it for a
// 90-day app token (pxa_...) kept in the phone's keychain, which the studio can
// revoke from Settings, Security on the web.
import * as SecureStore from "expo-secure-store";
import Constants from "expo-constants";
import { Platform } from "react-native";
import { createClient } from "../api/http";
import { createStudioApi } from "../api/studio";
import { apiBase } from "../lib/config";

type Listener = () => void;
const signedOutListeners = new Set<Listener>();

const TOKEN_KEY = "pixora.studio.token";
let token: string | null | undefined; // undefined = not read from the keychain yet

async function getToken(): Promise<string | null> {
  if (token === undefined) token = await read(TOKEN_KEY);
  return token;
}
async function setToken(t: string | null): Promise<void> {
  token = t;
  await write(TOKEN_KEY, t);
}

function deviceName(): string {
  const name = Constants.deviceName?.trim();
  if (name) return name.slice(0, 60);
  return Platform.OS === "ios" ? "iPhone" : Platform.OS === "android" ? "Android phone" : "web";
}

/** Screens call this; any 401 from the server signs the app out. */
export const api = createStudioApi(createClient(apiBase), {
  getToken,
  setToken,
  deviceName: deviceName(),
  onSignedOut: () => {
    void setToken(null);
    signedOutListeners.forEach((l) => l());
  },
});

export function onSignedOut(l: Listener): () => void {
  signedOutListeners.add(l);
  return () => signedOutListeners.delete(l);
}

const EMAIL_KEY = "pixora.studio.email";
const PUSH_KEY = "pixora.studio.pushToken";

async function read(key: string): Promise<string | null> {
  try {
    return await SecureStore.getItemAsync(key);
  } catch {
    return null; // web or a locked keychain: just don't remember
  }
}
async function write(key: string, value: string | null): Promise<void> {
  try {
    if (value) await SecureStore.setItemAsync(key, value);
    else await SecureStore.deleteItemAsync(key);
  } catch {
    // nothing to do: remembering is a convenience
  }
}

export const savedEmail = () => read(EMAIL_KEY);
export const saveEmail = (email: string | null) => write(EMAIL_KEY, email);
export const savedPushToken = () => read(PUSH_KEY);
export const savePushToken = (token: string | null) => write(PUSH_KEY, token);

/** The client's web pay page for an invoice (src/app/pay/[token]). */
export function payPageUrl(token: string): string {
  return `${apiBase}/pay/${encodeURIComponent(token)}`;
}

export { apiBase };
