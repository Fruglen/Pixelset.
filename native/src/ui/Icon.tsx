import Svg, { Circle, Path, Rect } from "react-native-svg";
import { color } from "../theme";

// Thin stroke icons drawn for Pixora (no icon font, no emoji).
export type IconName =
  | "share" | "menu" | "download" | "heart" | "heart-filled" | "back" | "close" | "plus" | "check"
  | "calendar" | "home" | "images" | "inbox" | "money" | "doc" | "user" | "phone" | "mail" | "search"
  | "tap" | "bell" | "chevron" | "more" | "send" | "folder";

const P: Record<IconName, string[]> = {
  share: ["M12 3v12", "M7 8l5-5 5 5", "M5 14v6h14v-6"],
  menu: ["M4 7h16", "M4 12h16", "M4 17h16"],
  download: ["M12 4v11", "M7 10l5 5 5-5", "M5 20h14"],
  heart: ["M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"],
  "heart-filled": ["M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"],
  back: ["M15 5l-7 7 7 7"],
  close: ["M6 6l12 12", "M18 6L6 18"],
  plus: ["M12 5v14", "M5 12h14"],
  check: ["M5 12.5l4.5 4.5L19 7"],
  calendar: ["M4 6h16v14H4z", "M4 10h16", "M8 3v4", "M16 3v4"],
  home: ["M4 11l8-7 8 7", "M6 10v10h12V10"],
  images: ["M3 5h14v12H3z", "M7 21h14V9", "M3 14l4-4 4 4 3-3 3 3"],
  inbox: ["M4 5h16v14H4z", "M4 13h5l1.5 2h3L15 13h5"],
  money: ["M3 7h18v10H3z", "M12 9.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5z"],
  doc: ["M6 3h9l4 4v14H6z", "M14 3v5h5", "M9 13h7", "M9 17h7"],
  user: ["M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8z", "M4 21c1-4 4.5-6 8-6s7 2 8 6"],
  phone: ["M5 4h4l2 5-2.5 1.5a11 11 0 0 0 5 5L15 13l5 2v4a1 1 0 0 1-1 1A16 16 0 0 1 4 5a1 1 0 0 1 1-1z"],
  mail: ["M3 6h18v12H3z", "M3 7l9 6 9-6"],
  search: ["M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z", "M20 20l-4-4"],
  tap: ["M8 12V5.5a1.5 1.5 0 0 1 3 0V11", "M11 10.5a1.5 1.5 0 0 1 3 0V12", "M14 11.5a1.5 1.5 0 0 1 3 0V15a6 6 0 0 1-6 6h-.5A5.5 5.5 0 0 1 6 18.5L4.5 15a1.5 1.5 0 0 1 2.6-1.4L8 15", "M5 5a7 7 0 0 1 3-2.5", "M19 5a7 7 0 0 0-3-2.5"],
  bell: ["M6 16V11a6 6 0 0 1 12 0v5l2 2H4z", "M10 20a2 2 0 0 0 4 0"],
  chevron: ["M9 5l7 7-7 7"],
  more: ["M5 12h.01", "M12 12h.01", "M19 12h.01"],
  send: ["M4 12l16-8-6 16-2.5-6.5z", "M11.5 13.5L20 4"],
  folder: ["M3 6h6l2 2h10v11H3z"],
};

export function Icon({ name, size = 22, tint = color.ink, strokeWidth = 1.8 }: { name: IconName; size?: number; tint?: string; strokeWidth?: number }) {
  const filled = name === "heart-filled";
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {P[name].map((d, i) => (
        <Path key={i} d={d} stroke={tint} strokeWidth={name === "more" ? 3 : strokeWidth} strokeLinecap="round" strokeLinejoin="round" fill={filled ? tint : "none"} />
      ))}
    </Svg>
  );
}

// Re-exported so screens can draw simple marks (frame corners) without another import.
export { Circle, Rect, Svg };
