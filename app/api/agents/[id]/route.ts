/* /api/agents/[id] — mutate or decommission a single fleet agent.
   Hide/unhide and status flips are logged to the activity feed.
   Core agents ("claude", "apollo") can never be deleted. */

import { NextResponse } from "next/server";
import { mutateDb, now, pushActivity } from "@/lib/store";
import type { Agent, AgentStatus, AgentTier } from "@/lib/types";

export const dynamic = "force-dynamic";

type Params = { params: Promise<{ id: string }> };

const STATUSES: AgentStatus[] = ["online", "idle", "busy", "offline", "error"];
const CORE_AGENTS = new Set(["claude", "apollo"]);

const STATUS_PHRASE: Record<AgentStatus, string> = {
  online: "brought online",
  idle: "set to idle",
  busy: "marked busy",
  offline: "taken offline",
  error: "flagged in error state",
};

/** PATCH { hidden?, status?, model?, name?, role?, endpoint?, tier?, version? } → { agent } */
export async function PATCH(req: Request, { params }: Params) {
  const { id } = await params;
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;

  if (body.status !== undefined && !STATUSES.includes(body.status as AgentStatus)) {
    return NextResponse.json({ error: "invalid status" }, { status: 400 });
  }
  if (body.hidden !== undefined && typeof body.hidden !== "boolean") {
    return NextResponse.json({ error: "invalid hidden flag" }, { status: 400 });
  }
  if (body.tier !== undefined && body.tier !== "frontier" && body.tier !== "free") {
    return NextResponse.json({ error: "invalid tier" }, { status: 400 });
  }

  const agent = await mutateDb((db): Agent | null => {
    const target = db.agents.find((a) => a.id === id);
    if (!target) return null;

    if (typeof body.name === "string" && body.name.trim()) target.name = body.name.trim();
    if (typeof body.role === "string" && body.role.trim()) target.role = body.role.trim();
    if (typeof body.model === "string" && body.model.trim()) target.model = body.model.trim();
    if (typeof body.endpoint === "string" && body.endpoint.trim()) {
      target.endpoint = body.endpoint.trim();
    }
    if (typeof body.version === "string" && body.version.trim()) {
      target.version = body.version.trim();
    }
    if (body.tier !== undefined) target.tier = body.tier as AgentTier;

    if (body.hidden !== undefined && body.hidden !== target.hidden) {
      target.hidden = body.hidden as boolean;
      pushActivity(
        db,
        target.hidden
          ? `${target.name} hidden from the command deck`
          : `${target.name} restored to the command deck`,
        target.id
      );
    }

    if (body.status !== undefined && body.status !== target.status) {
      target.status = body.status as AgentStatus;
      if (target.status === "online" || target.status === "busy") {
        target.lastActive = now();
      }
      pushActivity(db, `${target.name} ${STATUS_PHRASE[target.status]}`, target.id);
    }

    return { ...target };
  });

  if (!agent) {
    return NextResponse.json({ error: "agent not found" }, { status: 404 });
  }
  return NextResponse.json({ agent });
}

/** DELETE → { ok: true } — core agents are protected. */
export async function DELETE(_req: Request, { params }: Params) {
  const { id } = await params;

  if (CORE_AGENTS.has(id)) {
    return NextResponse.json(
      { error: "core agents cannot be decommissioned" },
      { status: 400 }
    );
  }

  const removed = await mutateDb((db) => {
    const target = db.agents.find((a) => a.id === id);
    if (!target) return false;
    db.agents = db.agents.filter((a) => a.id !== id);
    pushActivity(db, `Agent "${target.name}" decommissioned — removed from the fleet`);
    return true;
  });

  if (!removed) {
    return NextResponse.json({ error: "agent not found" }, { status: 404 });
  }
  return NextResponse.json({ ok: true });
}
