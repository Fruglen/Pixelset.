import { redirect } from "next/navigation";

// Contract templates are managed on the unified Studio Templates page
// (GLE-216); this index keeps direct links / bookmarks to
// /studio/contracts/templates from 404ing (the template editor lives at
// /studio/contracts/templates/[id]).
export default function ContractTemplatesIndexPage() {
  redirect("/studio/templates");
}
