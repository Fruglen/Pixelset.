import { db } from "./db";
import { emailGalleryActivity } from "./notify-email";

export async function logActivity(
  collectionId: string,
  type: string,
  detail = "",
  clientEmail = ""
) {
  await db.activity.create({ data: { collectionId, type, detail, clientEmail } });
  // P17: the photographer's gallery "Email On" toggles. Never blocks the client's action.
  void emailGalleryActivity(collectionId, type, detail, clientEmail).catch(() => {});
}
