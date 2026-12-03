import { redirect } from "next/navigation";

// The website Pages panel lives on /website (the page editor lives at
// /website/pages/[id]); this index keeps direct links to /website/pages
// from 404ing.
export default function WebsitePagesIndexPage() {
  redirect("/website");
}
