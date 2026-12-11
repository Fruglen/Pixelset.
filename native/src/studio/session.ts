import { createContext, useContext } from "react";

export type Session = { email: string | null; signOut: () => Promise<void> };
export const SessionContext = createContext<Session>({ email: null, signOut: async () => undefined });
export const useSession = () => useContext(SessionContext);
