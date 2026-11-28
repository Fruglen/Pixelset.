import type { Metadata } from "next";
import TvClient from "./tv-client";

// GLE-145: the TV browser experience. A viewer opens <host>/tv on a TV's web
// browser, types the 6-character code shown in their gallery, and the
// collection's films play full screen with remote/keyboard navigation. All
// data comes from POST /api/tv after the code (and password) check.

export const metadata: Metadata = {
  title: "Watch on TV",
  robots: { index: false, follow: false },
};

export default function TvPage() {
  return <TvClient />;
}
