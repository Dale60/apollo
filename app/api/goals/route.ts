import { NextResponse } from "next/server";
import { mutateDb, readDb, uid, pushActivity } from "@/lib/store";
import type { Goal } from "@/lib/types";

export const dynamic = "force-dynamic";

const HORIZONS = ["week", "month", "quarter"] as const;

function clampProgress(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value)) return null;
  return Math.max(0, Math.min(100, Math.round(value)));
}

/** GET /api/goals → { goals } */
export async function GET() {
  const db = await readDb();
  return NextResponse.json({ goals: db.goals });
}

/** POST /api/goals { text, horizon } → { goal } */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const text = typeof body.text === "string" ? body.text.trim() : "";
  if (!text) {
    return NextResponse.json({ error: "text is required" }, { status: 400 });
  }
  const horizon: Goal["horizon"] = HORIZONS.includes(body.horizon) ? body.horizon : "week";
  const goal: Goal = { id: uid(), text: text.slice(0, 280), horizon, progress: 0 };
  await mutateDb((db) => {
    db.goals.push(goal);
    pushActivity(db, `New ${horizon} goal set: ${goal.text}`);
  });
  return NextResponse.json({ goal }, { status: 201 });
}

/** PATCH /api/goals { id, progress } → { goal } (progress clamped 0-100) */
export async function PATCH(req: Request) {
  const body = await req.json().catch(() => ({}));
  const id = typeof body.id === "string" ? body.id : "";
  const progress = clampProgress(body.progress);
  if (!id || progress === null) {
    return NextResponse.json({ error: "id and numeric progress are required" }, { status: 400 });
  }
  const goal = await mutateDb((db) => {
    const g = db.goals.find((x) => x.id === id);
    if (!g) return null;
    const wasDone = g.progress >= 100;
    g.progress = progress;
    if (!wasDone && g.progress >= 100) {
      pushActivity(db, `Goal completed: ${g.text}`);
    }
    return { ...g };
  });
  if (!goal) {
    return NextResponse.json({ error: "goal not found" }, { status: 404 });
  }
  return NextResponse.json({ goal });
}

/** DELETE /api/goals?id=... → { ok } */
export async function DELETE(req: Request) {
  const id = new URL(req.url).searchParams.get("id") ?? "";
  if (!id) {
    return NextResponse.json({ error: "id is required" }, { status: 400 });
  }
  const removed = await mutateDb((db) => {
    const before = db.goals.length;
    db.goals = db.goals.filter((g) => g.id !== id);
    return db.goals.length < before;
  });
  if (!removed) {
    return NextResponse.json({ error: "goal not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
