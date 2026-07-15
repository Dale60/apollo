/* GET /api/sessions — list chat sessions, newest activity first.
   Returns summaries only (the rail shows titles and counts; the full
   transcript is fetched per-session from /api/sessions/[id]), so the
   payload stays small however long the chat history grows. */

import { NextResponse } from "next/server";
import { readDb } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  const db = await readDb();
  const sessions = [...db.sessions]
    .sort((a, b) => (a.updatedAt < b.updatedAt ? 1 : -1))
    .map((s) => ({
      id: s.id,
      title: s.title,
      agentId: s.agentId,
      createdAt: s.createdAt,
      updatedAt: s.updatedAt,
      messageCount: s.messages.length,
    }));
  return NextResponse.json({ sessions });
}
