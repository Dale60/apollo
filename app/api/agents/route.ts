import { NextResponse } from "next/server";
import { mutateDb, readDb, uid, pushActivity } from "@/lib/store";
import type { Agent } from "@/lib/types";

export const dynamic = "force-dynamic";

/** GET /api/agents → { agents, usage } */
export async function GET() {
  const db = await readDb();
  return NextResponse.json({ agents: db.agents, usage: db.usage.slice(0, 100) });
}

/** POST /api/agents { name, role?, provider?, model?, endpoint?, tier?, color? } → agent */
export async function POST(req: Request) {
  const body = await req.json().catch(() => ({}));
  const name = typeof body.name === "string" ? body.name.trim() : "";
  if (!name) {
    return NextResponse.json({ error: "name is required" }, { status: 400 });
  }
  const agent: Agent = {
    id: uid(),
    name,
    role: typeof body.role === "string" && body.role.trim() ? body.role.trim() : "Custom agent",
    provider: typeof body.provider === "string" && body.provider.trim() ? body.provider.trim() : "Custom",
    model: typeof body.model === "string" && body.model.trim() ? body.model.trim() : "unspecified",
    endpoint: typeof body.endpoint === "string" && body.endpoint.trim() ? body.endpoint.trim() : "not connected",
    version: "0.1",
    tier: body.tier === "frontier" ? "frontier" : "free",
    status: "offline",
    hidden: false,
    tokensUsed: 0,
    lastActive: null,
    color: typeof body.color === "string" && /^#[0-9a-fA-F]{6}$/.test(body.color) ? body.color : "#8b98ad",
  };
  await mutateDb((db) => {
    db.agents.push(agent);
    pushActivity(db, `Agent "${agent.name}" joined the fleet`, agent.id);
  });
  return NextResponse.json({ agent }, { status: 201 });
}
