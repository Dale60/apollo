/* /api/missions — the kanban board's collection endpoint.
   GET → { missions, agents (non-hidden) }; POST creates a mission. */

import { NextResponse } from "next/server";
import { readDb, mutateDb, uid, now, pushActivity } from "@/lib/store";
import type { Mission, MissionStage } from "@/lib/types";

export const dynamic = "force-dynamic";

const STAGES: MissionStage[] = ["plan", "build", "review", "ship"];

/** GET → { missions, agents }. All agents are returned (hidden included) so
    cards assigned to a hidden agent still resolve its name and color instead
    of falling back to "unassigned". */
export async function GET() {
  const db = await readDb();
  return NextResponse.json({
    missions: db.missions,
    agents: db.agents,
  });
}

/** POST { title, notes?, stage?, agentId? } → { mission } */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  const title = typeof body.title === "string" ? body.title.trim() : "";
  if (!title) {
    return NextResponse.json({ error: "title is required" }, { status: 400 });
  }
  const notes = typeof body.notes === "string" ? body.notes.trim() : "";
  const stage: MissionStage = STAGES.includes(body.stage as MissionStage)
    ? (body.stage as MissionStage)
    : "plan";
  const requestedAgent =
    typeof body.agentId === "string" && body.agentId.trim() ? body.agentId.trim() : null;

  const mission = await mutateDb((db) => {
    const t = now();
    const m: Mission = {
      id: uid(),
      title,
      notes,
      stage,
      agentId:
        requestedAgent && db.agents.some((a) => a.id === requestedAgent) ? requestedAgent : null,
      createdAt: t,
      updatedAt: t,
    };
    db.missions.unshift(m);
    pushActivity(db, `New mission: ${m.title}`, m.agentId);
    return m;
  });

  return NextResponse.json({ mission }, { status: 201 });
}
