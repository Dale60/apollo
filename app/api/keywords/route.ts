/* /api/keywords — watched-keyword list for Hermes Astros.
   GET → { keywords }, POST { term } adds (trimmed, case-insensitive dedupe),
   DELETE ?id= removes. */

import { NextResponse } from "next/server";
import { mutateDb, readDb, uid, now, pushActivity } from "@/lib/store";
import type { Keyword } from "@/lib/types";

export const dynamic = "force-dynamic";

/** GET /api/keywords → { keywords } */
export async function GET() {
  const db = await readDb();
  return NextResponse.json({ keywords: db.keywords });
}

/** POST /api/keywords { term } → { keyword } */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const term = typeof body.term === "string" ? body.term.trim().slice(0, 80) : "";
  if (!term) {
    return NextResponse.json({ error: "term is required" }, { status: 400 });
  }

  const result = await mutateDb((db) => {
    const existing = db.keywords.find(
      (k) => k.term.toLowerCase() === term.toLowerCase()
    );
    if (existing) return { duplicate: true as const, keyword: existing };
    const keyword: Keyword = { id: uid(), term, addedAt: now() };
    db.keywords.push(keyword);
    pushActivity(db, `Hermes Astros now watching "${term}"`, "astros");
    return { duplicate: false as const, keyword };
  });

  if (result.duplicate) {
    return NextResponse.json(
      { error: `Already watching "${result.keyword.term}"`, keyword: result.keyword },
      { status: 409 }
    );
  }
  return NextResponse.json({ keyword: result.keyword }, { status: 201 });
}

/** DELETE /api/keywords?id=... → { ok } */
export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }
  const removed = await mutateDb((db) => {
    const target = db.keywords.find((k) => k.id === id);
    if (!target) return false;
    db.keywords = db.keywords.filter((k) => k.id !== id);
    return true;
  });
  if (!removed) {
    return NextResponse.json({ error: "keyword not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
