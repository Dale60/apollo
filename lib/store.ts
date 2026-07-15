/* File-backed store for Agent OS. Local-first: everything lives in data/os.json.
   Server-side only — import from route handlers and server components. */

import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import type { Database } from "./types";

const DATA_DIR = path.join(process.cwd(), "data");
const DB_PATH = path.join(DATA_DIR, "os.json");

export function uid(): string {
  return randomUUID().slice(0, 8);
}

export function now(): string {
  return new Date().toISOString();
}

function seed(): Database {
  const t = now();
  return {
    agents: [
      {
        id: "claude",
        name: "Claude",
        role: "Frontier reasoning & builds",
        provider: "Anthropic",
        model: "claude-opus-4-8",
        endpoint: "api.anthropic.com/v1/messages",
        version: "4.8",
        tier: "frontier",
        status: "online",
        hidden: false,
        tokensUsed: 0,
        lastActive: t,
        color: "#4fe3c1",
      },
      {
        id: "apollo",
        name: "Hermes Apollo",
        role: "Voice agent",
        provider: "Agent OS",
        model: "claude-opus-4-8",
        endpoint: "local /api/chat",
        version: "2.1",
        tier: "frontier",
        status: "online",
        hidden: false,
        tokensUsed: 0,
        lastActive: t,
        color: "#f0b45b",
      },
      {
        id: "oracle",
        name: "Hermes Oracle",
        role: "News & signals",
        provider: "Agent OS",
        model: "hn.algolia.com feed",
        endpoint: "local /api/news",
        version: "1.4",
        tier: "free",
        status: "idle",
        hidden: false,
        tokensUsed: 0,
        lastActive: null,
        color: "#62b6f0",
      },
      {
        id: "astros",
        name: "Hermes Astros",
        role: "Keyword ideas engine",
        provider: "Agent OS",
        model: "claude-opus-4-8",
        endpoint: "local /api/ideas",
        version: "1.2",
        tier: "frontier",
        status: "idle",
        hidden: false,
        tokensUsed: 0,
        lastActive: null,
        color: "#9d8cff",
      },
      {
        id: "openclaw",
        name: "OpenClaw",
        role: "Browser automation",
        provider: "OpenClaw",
        model: "openclaw-local",
        endpoint: "not connected",
        version: "0.9",
        tier: "free",
        status: "offline",
        hidden: false,
        tokensUsed: 0,
        lastActive: null,
        color: "#f06a6a",
      },
      {
        id: "omniroot",
        name: "Omniroot",
        role: "Free coder",
        provider: "Open source",
        model: "omniroot-free",
        endpoint: "not connected",
        version: "0.3",
        tier: "free",
        status: "offline",
        hidden: false,
        tokensUsed: 0,
        lastActive: null,
        color: "#8b98ad",
      },
    ],
    todos: [
      { id: uid(), text: "Review Oracle's overnight signals", done: false, createdAt: t },
      { id: uid(), text: "Ship one piece of content from the Factory", done: false, createdAt: t },
      { id: uid(), text: "Log today's lesson into the Memory Galaxy", done: false, createdAt: t },
    ],
    missions: [
      {
        id: uid(),
        title: "Wire Oracle → Factory one-click publish",
        notes: "News card should draft a blog post in one click.",
        stage: "ship",
        agentId: "claude",
        createdAt: t,
        updatedAt: t,
      },
      {
        id: uid(),
        title: "Improve Kanban drag & drop UX",
        notes: "Smoother column transitions, agent avatars on cards.",
        stage: "plan",
        agentId: null,
        createdAt: t,
        updatedAt: t,
      },
      {
        id: uid(),
        title: "Voice mode for Apollo",
        notes: "Web Speech API in, speech synthesis out.",
        stage: "review",
        agentId: "apollo",
        createdAt: t,
        updatedAt: t,
      },
    ],
    ideas: [],
    keywords: [
      { id: uid(), term: "claude agent os", addedAt: t },
      { id: uid(), term: "ai automation", addedAt: t },
      { id: uid(), term: "voice agents", addedAt: t },
    ],
    news: [],
    newsFetchedAt: null,
    content: [],
    sessions: [],
    settings: {
      tokenDiet: "off",
      model: "claude-opus-4-8",
      voice: "",
      autoSpeak: false,
      operatorName: "Operator",
    },
    goals: [
      { id: uid(), text: "Publish 5 pieces of content this week", horizon: "week", progress: 20 },
      { id: uid(), text: "Automate the daily news → content loop", horizon: "month", progress: 55 },
      { id: uid(), text: "Grow the memory vault to 100 linked notes", horizon: "quarter", progress: 10 },
    ],
    journal: [],
    usage: [],
    activity: [
      { id: uid(), at: t, agentId: null, text: "Agent OS initialized. All systems nominal." },
    ],
  };
}

let writeQueue: Promise<unknown> = Promise.resolve();

/* In-memory cache of the parsed database. This process is the only writer
   (mutations serialize through writeQueue), so the cache is authoritative
   once loaded; it also makes first-boot seeding single-flight — concurrent
   requests on a fresh install share one seed instead of racing competing
   seeds (seed() generates fresh random ids per call) to disk. */
let cache: Database | null = null;
let loading: Promise<Database> | null = null;

async function loadFresh(): Promise<Database> {
  let raw: string;
  try {
    raw = await fs.readFile(DB_PATH, "utf8");
  } catch {
    // Missing file (or unreadable): genuine first run — seed once.
    const db = seed();
    await persist(db);
    return db;
  }
  try {
    // Merge any keys added after the file was first created.
    return { ...seed(), ...(JSON.parse(raw) as Database) };
  } catch {
    // Corrupt JSON (e.g. a hand-edit gone wrong): never silently destroy
    // the operator's data — set it aside and start fresh.
    const backup = DB_PATH + ".corrupt-" + Date.now();
    await fs.copyFile(DB_PATH, backup).catch(() => {});
    console.error(`[agent-os] data/os.json was unreadable; backed up to ${backup}`);
    const db = seed();
    await persist(db);
    return db;
  }
}

async function load(): Promise<Database> {
  if (cache) return cache;
  if (!loading) {
    loading = loadFresh()
      .then((db) => {
        cache = db;
        return db;
      })
      .finally(() => {
        loading = null;
      });
  }
  return loading;
}

async function persist(db: Database): Promise<void> {
  await fs.mkdir(DATA_DIR, { recursive: true });
  const tmp = DB_PATH + ".tmp";
  await fs.writeFile(tmp, JSON.stringify(db, null, 2), "utf8");
  await fs.rename(tmp, DB_PATH);
  cache = db;
}

/** Read the whole database. */
export async function readDb(): Promise<Database> {
  return load();
}

/** Atomically read-modify-write. Mutations are serialized process-wide. */
export async function mutateDb<T>(fn: (db: Database) => T | Promise<T>): Promise<T> {
  const run = async () => {
    const db = await load();
    try {
      const result = await fn(db);
      await persist(db);
      return result;
    } catch (err) {
      // fn mutates in place; drop the (possibly half-mutated) cache so the
      // next read reloads the last good state from disk.
      cache = null;
      throw err;
    }
  };
  const next = writeQueue.then(run, run);
  writeQueue = next.catch(() => {});
  return next;
}

/** Set an agent's status (and refresh lastActive) — the one place routes
    should flip agent state so the Command Deck stays consistent. */
export function setAgentStatus(
  db: Database,
  agentId: string,
  status: Database["agents"][number]["status"]
): void {
  const agent = db.agents.find((a) => a.id === agentId);
  if (!agent) return;
  agent.status = status;
  agent.lastActive = now();
}

/** Append an activity-feed event (keeps the latest 200). */
export function pushActivity(db: Database, text: string, agentId: string | null = null): void {
  db.activity.unshift({ id: uid(), at: now(), agentId, text });
  db.activity = db.activity.slice(0, 200);
}

/** Record token usage and attribute it to an agent. */
export function pushUsage(
  db: Database,
  agentId: string,
  inputTokens: number,
  outputTokens: number,
  label: string
): void {
  db.usage.unshift({ id: uid(), at: now(), agentId, inputTokens, outputTokens, label });
  db.usage = db.usage.slice(0, 500);
  const agent = db.agents.find((a) => a.id === agentId);
  if (agent) {
    agent.tokensUsed += outputTokens;
    agent.lastActive = now();
  }
}
