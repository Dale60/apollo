import { NextResponse } from "next/server";
import { deleteNote, readNote } from "@/lib/vault";
import { mutateDb, pushActivity } from "@/lib/store";

export const dynamic = "force-dynamic";

/** GET /api/vault/[slug] → { note } (404 if the star does not exist) */
export async function GET(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const note = await readNote(slug);
  if (!note) {
    return NextResponse.json({ error: "note not found" }, { status: 404 });
  }
  return NextResponse.json({ note });
}

/** DELETE /api/vault/[slug] → { ok: true } (400 for the permanent root note) */
export async function DELETE(
  _req: Request,
  { params }: { params: Promise<{ slug: string }> }
) {
  const { slug } = await params;
  const note = await readNote(slug);
  if (!note) {
    return NextResponse.json({ error: "note not found" }, { status: 404 });
  }
  const ok = await deleteNote(slug);
  if (!ok) {
    return NextResponse.json(
      { error: "the root memory is permanent — it cannot be deleted" },
      { status: 400 }
    );
  }
  await mutateDb((db) => {
    pushActivity(db, `Memory removed: ${note.title}`);
  });
  return NextResponse.json({ ok: true });
}
