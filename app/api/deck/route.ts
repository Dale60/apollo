import { NextResponse } from "next/server";
import { readDb } from "@/lib/store";
import { listNotes } from "@/lib/vault";
import type { MissionStage } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * GET /api/deck → everything the Command Deck needs in one round trip:
 * { agents, todos, goals, activity, usage, journal, newsFetchedAt, counts }
 */
export async function GET() {
  try {
    const [db, notes] = await Promise.all([readDb(), listNotes()]);

    // Token usage summary — everything derives from the same source (the
    // rolling usage log, capped at 500 events) so in/out totals and the
    // per-agent bars stay mutually consistent. Lifetime per-agent counters
    // live on the agent records shown in the Agent Desks table.
    const totalInput = db.usage.reduce((sum, u) => sum + u.inputTokens, 0);
    const totalOutput = db.usage.reduce((sum, u) => sum + u.outputTokens, 0);
    const outputByAgent = new Map<string, number>();
    for (const u of db.usage) {
      outputByAgent.set(u.agentId, (outputByAgent.get(u.agentId) ?? 0) + u.outputTokens);
    }
    const perAgent = db.agents
      .filter((a) => !a.hidden)
      .map((a) => ({
        agentId: a.id,
        name: a.name,
        color: a.color,
        output: outputByAgent.get(a.id) ?? 0,
      }))
      .sort((a, b) => b.output - a.output);

    const missions: Record<MissionStage, number> = { plan: 0, build: 0, review: 0, ship: 0 };
    for (const m of db.missions) missions[m.stage] += 1;

    const journal = [...db.journal]
      .sort((a, b) => (a.date < b.date ? 1 : a.date > b.date ? -1 : 0))
      .slice(0, 10);

    return NextResponse.json({
      agents: db.agents,
      todos: db.todos,
      goals: db.goals,
      activity: db.activity.slice(0, 30),
      usage: { totalInput, totalOutput, perAgent },
      journal,
      newsFetchedAt: db.newsFetchedAt,
      counts: {
        missions,
        content: db.content.length,
        sessions: db.sessions.length,
        notes: notes.length,
      },
    });
  } catch (err) {
    console.error("GET /api/deck failed", err);
    return NextResponse.json({ error: "deck unavailable" }, { status: 500 });
  }
}
