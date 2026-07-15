/* /api/sessions/[id] — read, delete, or log a chat session to the memory vault. */

import { NextResponse } from "next/server";
import { readDb, mutateDb, pushActivity } from "@/lib/store";
import { writeNote } from "@/lib/vault";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

/** GET → { session } */
export async function GET(_req: Request, { params }: Params) {
  const { id } = await params;
  const db = await readDb();
  const session = db.sessions.find((s) => s.id === id);
  if (!session) {
    return NextResponse.json({ error: "session not found" }, { status: 404 });
  }
  return NextResponse.json({ session });
}

/** DELETE → { ok: true } */
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const removed = await mutateDb((db) => {
    const session = db.sessions.find((s) => s.id === id);
    if (!session) return false;
    db.sessions = db.sessions.filter((s) => s.id !== id);
    pushActivity(db, `Chat session "${session.title}" deleted`, session.agentId);
    return true;
  });
  if (!removed) {
    return NextResponse.json({ error: "session not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

/** POST { action: "log-to-memory" } → { note } — write the transcript to the vault. */
export async function POST(req: Request, { params }: Params) {
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  if (body.action !== "log-to-memory") {
    return NextResponse.json({ error: "unsupported action" }, { status: 400 });
  }

  const db = await readDb();
  const session = db.sessions.find((s) => s.id === id);
  if (!session) {
    return NextResponse.json({ error: "session not found" }, { status: 404 });
  }
  if (session.messages.length === 0) {
    return NextResponse.json({ error: "session has no messages to log" }, { status: 400 });
  }

  const agent = db.agents.find((a) => a.id === session.agentId);
  const operator = db.settings.operatorName || "Operator";
  const agentName = agent?.name ?? "Assistant";

  const transcript = [
    `Chat transcript with ${agentName} — ${session.messages.length} messages, started ${session.createdAt.slice(0, 10)}.`,
    "",
    ...session.messages.map((m) =>
      [`### ${m.role === "user" ? operator : agentName}`, "", m.content.trim(), ""].join("\n")
    ),
  ].join("\n");

  const note = await writeNote({
    title: "Chat — " + session.title,
    body: transcript,
    tags: ["chat"],
    kind: "chat",
    linkTo: ["agent-os"],
  });

  await mutateDb((mdb) => {
    pushActivity(mdb, `Chat "${session.title}" logged to the memory vault`, session.agentId);
  });

  return NextResponse.json({ note });
}
