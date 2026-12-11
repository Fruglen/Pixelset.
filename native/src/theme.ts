// The Contact Sheet look Glen picked: bright white, crisp black type, frame
// numbers like a printed proof sheet, and red only for picks and things that
// need the photographer. Square corners, thin grey rules.
export const color = {
  paper: "#FFFFFF",
  ink: "#111111",
  muted: "#555555", // 7.4:1 on white
  rule: "#E2E2E2",
  pick: "#D7261E", // 5.0:1 on white
  wash: "#F5F5F5",
  ok: "#1E7A3E",
  placeholder: "#C9C3BA",
} as const;

export const font = {
  regular: "InterTight_500Medium",
  bold: "InterTight_700Bold",
  heavy: "InterTight_800ExtraBold",
  mono: "IBMPlexMono_400Regular",
  monoMedium: "IBMPlexMono_500Medium",
} as const;

export const space = { xs: 4, sm: 8, md: 12, lg: 16, xl: 20, xxl: 28 } as const;

/** Smallest tap target, per Apple and Google guidance. */
export const TAP = 44;
