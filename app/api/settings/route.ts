import { NextResponse } from "next/server";
import { mutateDb, readDb, pushActivity } from "@/lib/store";
import { hasApiKey, MODELS } from "@/lib/anthropic";
import type { Settings, TokenDietMode } from "@/lib/types";

export const dynamic = "force-dynamic";

const DIET_MODES: TokenDietMode[] = ["off", "rtk", "caveman", "ponytail"];

/** GET /api/settings → { settings, hasKey, models } */
export async function GET() {
  const db = await readDb();
  return NextResponse.json({
    settings: db.settings,
    hasKey: hasApiKey(),
    models: MODELS,
  });
}

/** PATCH /api/settings { tokenDiet?, model?, voice?, autoSpeak?, operatorName? } → { settings } */
export async function PATCH(req: Request) {
  const body: unknown = await req.json().catch(() => null);
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return NextResponse.json({ error: "expected a JSON object body" }, { status: 400 });
  }
  const b = body as Record<string, unknown>;

  const updates: Partial<Settings> = {};
  const errors: string[] = [];

  if ("tokenDiet" in b) {
    if (typeof b.tokenDiet === "string" && DIET_MODES.includes(b.tokenDiet as TokenDietMode)) {
      updates.tokenDiet = b.tokenDiet as TokenDietMode;
    } else {
      errors.push("tokenDiet must be one of off|rtk|caveman|ponytail");
    }
  }
  if ("model" in b) {
    if (typeof b.model === "string" && b.model.trim().length > 0) {
      updates.model = b.model.trim();
    } else {
      errors.push("model must be a non-empty string");
    }
  }
  if ("autoSpeak" in b) {
    if (typeof b.autoSpeak === "boolean") {
      updates.autoSpeak = b.autoSpeak;
    } else {
      errors.push("autoSpeak must be a boolean");
    }
  }
  if ("voice" in b) {
    if (typeof b.voice === "string") {
      updates.voice = b.voice;
    } else {
      errors.push("voice must be a string");
    }
  }
  if ("operatorName" in b) {
    if (typeof b.operatorName === "string" && b.operatorName.trim().length > 0) {
      updates.operatorName = b.operatorName.trim().slice(0, 60);
    } else {
      errors.push("operatorName must be a non-empty string");
    }
  }

  if (errors.length > 0) {
    return NextResponse.json({ error: errors.join("; ") }, { status: 400 });
  }
  if (Object.keys(updates).length === 0) {
    return NextResponse.json({ error: "no recognized settings fields in body" }, { status: 400 });
  }

  const settings = await mutateDb((db) => {
    const prev = { ...db.settings };
    Object.assign(db.settings, updates);

    if (updates.tokenDiet !== undefined && updates.tokenDiet !== prev.tokenDiet) {
      pushActivity(db, `Token diet switched to ${updates.tokenDiet.toUpperCase()}`);
    }
    if (updates.model !== undefined && updates.model !== prev.model) {
      const label = MODELS.find((m) => m.id === updates.model)?.label ?? updates.model;
      pushActivity(db, `Default model switched to ${label}`);
    }
    return { ...db.settings };
  });

  return NextResponse.json({ settings });
}
