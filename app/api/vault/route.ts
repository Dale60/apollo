import { NextResponse } from "next/server";
import { listNotes, writeNote } from "@/lib/vault";
import { mutateDb, pushActivity, uid } from "@/lib/store";
import type { MemoryNote } from "@/lib/types";

export const dynamic = "force-dynamic";

const KINDS: MemoryNote["kind"][] = ["memory", "lesson", "chat", "system"];

/** GET /api/vault → { notes: MemoryNote[] } */
export async function GET() {
  try {
    const notes = await listNotes();
    return NextResponse.json({ notes });
  } catch {
    return NextResponse.json({ error: "vault unreadable" }, { status: 500 });
  }
}

/** POST /api/vault { title, body, tags?, kind?, linkTo? } → { note }
    kind "lesson" also logs a journal entry (kind "lesson");
    kind "memory" tagged "work" logs a journal entry (kind "work"). */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return NextResponse.json({ error: "title is required" }, { status: 400 });
  }
  const text = typeof body.body === "string" ? body.body : "";
  const tags: string[] = Array.isArray(body.tags)
    ? body.tags
        .filter((t: unknown): t is string => typeof t === "string" && t.trim().length > 0)
        .map((t: string) => t.trim())
    : [];
  const kind: MemoryNote["kind"] = KINDS.includes(body.kind) ? body.kind : "memory";
  const linkTo: string[] | undefined = Array.isArray(body.linkTo)
    ? body.linkTo.filter((s: unknown): s is string => typeof s === "string" && s.trim().length > 0)
    : undefined;

  let note: MemoryNote;
  try {
    note = await writeNote({ title, body: text, tags, kind, linkTo });
  } catch {
    return NextResponse.json({ error: "could not write note" }, { status: 500 });
  }

  await mutateDb((db) => {
    pushActivity(db, `New memory: ${note.title}`);
    const today = new Date().toISOString().slice(0, 10);
    if (kind === "lesson") {
      db.journal.push({ id: uid(), date: today, text: note.title, kind: "lesson" });
    } else if (kind === "memory" && tags.includes("work")) {
      db.journal.push({ id: uid(), date: today, text: note.title, kind: "work" });
    }
  });

  return NextResponse.json({ note }, { status: 201 });
}
