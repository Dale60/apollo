/* /api/content — the Content Factory library.
   GET → { content } newest first.
   PATCH { id, status } → { item } (publishing logs an activity event).
   DELETE ?id= → { ok }.
   POST { id, action: "log-to-vault" } → { note } — writes the piece into
   the memory vault, wiki-linked back to the [[agent-os]] root note. */

import { NextResponse } from "next/server";
import { mutateDb, readDb, pushActivity } from "@/lib/store";
import { writeNote } from "@/lib/vault";
import type { ContentItem } from "@/lib/types";

export const dynamic = "force-dynamic";

/** GET /api/content → { content } (newest first) */
export async function GET() {
  const db = await readDb();
  const content = [...db.content].sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return NextResponse.json({ content });
}

/** PATCH /api/content { id, status } → { item } */
export async function PATCH(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof body.id === "string" ? body.id : "";
  const status = typeof body.status === "string" ? body.status : "";

  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }
  if (status !== "draft" && status !== "published") {
    return NextResponse.json(
      { error: 'status must be "draft" or "published"' },
      { status: 400 }
    );
  }

  const item = await mutateDb((db) => {
    const it = db.content.find((c) => c.id === id);
    if (!it) return null;
    const wasDraft = it.status !== "published";
    it.status = status as ContentItem["status"];
    if (status === "published" && wasDraft) {
      pushActivity(db, `Published: ${it.title}`, it.agentId);
    }
    return { ...it };
  });

  if (!item) {
    return NextResponse.json({ error: "content item not found" }, { status: 404 });
  }
  return NextResponse.json({ item });
}

/** DELETE /api/content?id=… → { ok: true } */
export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id) {
    return NextResponse.json({ error: "id query param is required" }, { status: 400 });
  }

  const removed = await mutateDb((db) => {
    const idx = db.content.findIndex((c) => c.id === id);
    if (idx === -1) return null;
    const [it] = db.content.splice(idx, 1);
    return it;
  });

  if (!removed) {
    return NextResponse.json({ error: "content item not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}

/** POST /api/content { id, action: "log-to-vault" } → { note } */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const id = typeof body.id === "string" ? body.id : "";
  const action = typeof body.action === "string" ? body.action : "";

  if (action !== "log-to-vault") {
    return NextResponse.json({ error: 'action must be "log-to-vault"' }, { status: 400 });
  }
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }

  const db = await readDb();
  const item = db.content.find((c) => c.id === id);
  if (!item) {
    return NextResponse.json({ error: "content item not found" }, { status: 404 });
  }

  const note = await writeNote({
    title: item.title,
    body:
      `Factory ${item.kind} · topic: "${item.topic}" · drafted ${item.createdAt.slice(0, 10)}` +
      "\n\n" +
      item.body,
    tags: ["content", item.kind],
    kind: "memory",
    linkTo: ["agent-os"],
  });

  await mutateDb((d) => {
    pushActivity(d, `Logged to vault: ${item.title}`, item.agentId);
  });

  return NextResponse.json({ note });
}
