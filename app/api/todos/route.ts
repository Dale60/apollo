import { NextResponse } from "next/server";
import { mutateDb, readDb, uid, now, pushActivity } from "@/lib/store";
import type { Todo } from "@/lib/types";

export const dynamic = "force-dynamic";

/** GET /api/todos → { todos } */
export async function GET() {
  const db = await readDb();
  return NextResponse.json({ todos: db.todos });
}

/** POST /api/todos { text } → { todo } */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) {
    return NextResponse.json({ error: "text is required" }, { status: 400 });
  }
  const todo: Todo = { id: uid(), text: text.slice(0, 280), done: false, createdAt: now() };
  await mutateDb((db) => {
    db.todos.unshift(todo);
  });
  return NextResponse.json({ todo }, { status: 201 });
}

/** PATCH /api/todos { id, done? } → { todo } */
export async function PATCH(req: Request) {
  const body = await req.json().catch(() => ({}));
  const id = typeof body.id === "string" ? body.id : "";
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }
  const todo = await mutateDb((db) => {
    const t = db.todos.find((x) => x.id === id);
    if (!t) return null;
    if (typeof body.done === "boolean" && body.done !== t.done) {
      t.done = body.done;
      if (t.done) pushActivity(db, `To-do shipped: ${t.text}`);
    }
    return { ...t };
  });
  if (!todo) {
    return NextResponse.json({ error: "todo not found" }, { status: 404 });
  }
  return NextResponse.json({ todo });
}

/** DELETE /api/todos?id=... → { ok } */
export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }
  const removed = await mutateDb((db) => {
    const before = db.todos.length;
    db.todos = db.todos.filter((t) => t.id !== id);
    return db.todos.length < before;
  });
  if (!removed) {
    return NextResponse.json({ error: "todo not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
