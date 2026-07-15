/* Shared domain types for Agent OS. Every module builds against these. */

export type AgentStatus = "online" | "idle" | "busy" | "offline" | "error";

export type AgentTier = "frontier" | "free";

export interface Agent {
  id: string;
  name: string;
  role: string; // e.g. "Coding", "Voice", "Research"
  provider: string; // e.g. "Anthropic", "OpenClaw", "Local"
  model: string; // model id string shown on the Command Deck
  endpoint: string; // display-only endpoint label
  version: string;
  tier: AgentTier;
  status: AgentStatus;
  hidden: boolean;
  tokensUsed: number; // lifetime output tokens attributed to this agent
  lastActive: string | null; // ISO timestamp
  color: string; // hex accent used in UI
}

export interface Todo {
  id: string;
  text: string;
  done: boolean;
  createdAt: string;
}

export type MissionStage = "plan" | "build" | "review" | "ship";

export interface Mission {
  id: string;
  title: string;
  notes: string;
  stage: MissionStage;
  agentId: string | null; // assigned agent
  createdAt: string;
  updatedAt: string;
}

export interface Idea {
  id: string;
  keyword: string; // keyword/topic that spawned it
  title: string; // recommended content title
  angle: string; // why this angle works
  createdAt: string;
  status: "new" | "queued" | "done";
}

export interface Keyword {
  id: string;
  term: string;
  addedAt: string;
}

export interface NewsItem {
  id: string;
  title: string;
  url: string;
  source: string;
  points: number;
  fetchedAt: string;
}

export type ContentKind = "blog" | "social" | "video-script" | "research";

export interface ContentItem {
  id: string;
  kind: ContentKind;
  topic: string;
  title: string;
  body: string; // markdown
  createdAt: string;
  agentId: string | null;
  status: "draft" | "published";
}

export type ChatRole = "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
  at: string;
}

export interface ChatSession {
  id: string;
  title: string;
  agentId: string;
  messages: ChatMessage[];
  createdAt: string;
  updatedAt: string;
}

export type TokenDietMode = "off" | "rtk" | "caveman" | "ponytail";

export interface Settings {
  tokenDiet: TokenDietMode;
  model: string; // Anthropic model id used for live generation
  voice: string; // preferred speech-synthesis voice name ("" = default)
  autoSpeak: boolean; // speak Apollo replies aloud
  operatorName: string;
}

export interface Goal {
  id: string;
  text: string;
  horizon: "week" | "month" | "quarter";
  progress: number; // 0..100
}

export interface JournalEntry {
  id: string;
  date: string; // YYYY-MM-DD
  text: string;
  kind: "work" | "lesson";
}

export interface UsageEvent {
  id: string;
  at: string;
  agentId: string;
  inputTokens: number;
  outputTokens: number;
  label: string; // what the tokens were spent on
}

export interface ActivityEvent {
  id: string;
  at: string;
  agentId: string | null;
  text: string; // e.g. "Oracle pulled 8 fresh signals"
}

/** A note in the memory vault (markdown file on disk). */
export interface MemoryNote {
  slug: string; // filename without .md
  title: string;
  tags: string[];
  links: string[]; // slugs of [[wiki-linked]] notes
  body: string;
  createdAt: string;
  kind: "memory" | "lesson" | "chat" | "system";
}

/** Shape of the on-disk JSON database (data/os.json). */
export interface Database {
  agents: Agent[];
  todos: Todo[];
  missions: Mission[];
  ideas: Idea[];
  keywords: Keyword[];
  news: NewsItem[];
  newsFetchedAt: string | null;
  content: ContentItem[];
  sessions: ChatSession[];
  settings: Settings;
  goals: Goal[];
  journal: JournalEntry[];
  usage: UsageEvent[];
  activity: ActivityEvent[];
}
