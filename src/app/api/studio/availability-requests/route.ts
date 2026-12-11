import { NextResponse } from "next/server";
import { db } from "@/lib/db";
import { getCurrentUser } from "@/lib/auth";

// M09: requests for times outside posted availability.
export async function GET() {
  const user = await getCurrentUser();
  if (!user) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const requests = await db.availabilityRequest.findMany({
    where: { userId: user.id },
    orderBy: [{ status: "desc" }, { createdAt: "desc" }],
    take: 100,
  });
  return NextResponse.json({ requests });
}
