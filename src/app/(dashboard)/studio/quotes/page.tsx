import { redirect } from "next/navigation";

// GLE-216: quotes are listed and created on the Invoices page (the quote
// editor lives at /studio/quotes/[id]). This index keeps the sidebar /
// "+ Create > Quote" / Templates links from 404ing.
export default async function QuotesIndexPage(props: { searchParams: Promise<{ new?: string }> }) {
  const searchParams = await props.searchParams;
  redirect(searchParams.new === "1" ? "/studio/invoices?new=1&kind=quote" : "/studio/invoices");
}
