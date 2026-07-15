/* /api/missions/[id] — update or delete a single mission.
   Moving a mission into "ship" logs activity and writes a memory-vault note. */

import { NextResponse } from "next/server";
import { mutateDb, now, pushActivity } from "@/lib/store";
import { writeNote } from "@/lib/vault";
import type { Mission, MissionStage } from "@/lib/types";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const STAGES: MissionStage[] = ["plan", "build", "review", "ship"];

/** PATCH { stage?, agentId?, title?, notes? } → { mission } */
export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (body.stage !== undefined && !STAGES.includes(body.stage as MissionStage)) {
    return NextResponse.json({ error: "invalid stage" }, { status: 400 });
  }
  if (
    body.agentId !== undefined &&
    body.agentId !== null &&
    typeof body.agentId !== "string"
  ) {
    return NextResponse.json({ error: "invalid agentId" }, { status: 400 });
  }

  const result = await mutateDb((db) => {
    const mission = db.missions.find((m) => m.id === id);
    if (!mission) return null;

    if (typeof body.title === "string" && body.title.trim()) {
      mission.title = body.title.trim();
    }
    if (typeof body.notes === "string") {
      mission.notes = body.notes.trim();
    }
    if (body.agentId !== undefined) {
      const requested = typeof body.agentId === "string" ? body.agentId.trim() : null;
      mission.agentId =
        requested && db.agents.some((a) => a.id === requested) ? requested : null;
    }

    let shipped = false;
    if (body.stage !== undefined) {
      const nextStage = body.stage as MissionStage;
      if (nextStage === "ship" && mission.stage !== "ship") shipped = true;
      mission.stage = nextStage;
    }

    mission.updatedAt = now();
    if (shipped) pushActivity(db, `Mission shipped: ${mission.title}`, mission.agentId);
    return { mission: { ...mission } as Mission, shipped };
  });

  if (!result) {
    return NextResponse.json({ error: "mission not found" }, { status: 404 });
  }

  if (result.shipped) {
    // Every shipped mission becomes a star in the Memory Galaxy.
    await writeNote({
      title: "Shipped — " + result.mission.title,
      body: result.mission.notes || "Mission completed.",
      tags: ["mission"],
      kind: "memory",
      linkTo: ["agent-os"],
    });
  }

  return NextResponse.json({ mission: result.mission });
}

/** DELETE → { ok: true } */
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;
  const removed = await mutateDb((db) => {
    const mission = db.missions.find((m) => m.id === id);
    if (!mission) return false;
    db.missions = db.missions.filter((m) => m.id !== id);
    pushActivity(db, `Mission scrapped: ${mission.title}`, mission.agentId);
    return true;
  });
  if (!removed) {
    return NextResponse.json({ error: "mission not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
