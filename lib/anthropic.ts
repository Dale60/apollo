/* Claude integration for Agent OS.
   Live mode when ANTHROPIC_API_KEY is set; graceful offline mode otherwise.
   Server-side only. */

import Anthropic from "@anthropic-ai/sdk";
import type { TokenDietMode } from "./types";

export const MODELS = [
  { id: "claude-opus-4-8", label: "Claude Opus 4.8", tier: "frontier" },
  { id: "claude-sonnet-5", label: "Claude Sonnet 5", tier: "frontier" },
  { id: "claude-haiku-4-5", label: "Claude Haiku 4.5", tier: "fast" },
] as const;

export const DEFAULT_MODEL = "claude-opus-4-8";

export function hasApiKey(): boolean {
  return Boolean(process.env.ANTHROPIC_API_KEY);
}

let client: Anthropic | null = null;

export function getClient(): Anthropic {
  if (!client) client = new Anthropic();
  return client;
}

/* ── Token diet ────────────────────────────────────────────────────────
   Three prompt-level token minimizers, as featured on the Command Deck:
   RTK cuts the fluff, Caveman answers like a caveman, Ponytail codes like
   a lazy senior dev who refuses to write more than necessary.           */

export const TOKEN_DIETS: Record<
  Exclude<TokenDietMode, "off">,
  { label: string; blurb: string; prompt: string }
> = {
  rtk: {
    label: "RTK",
    blurb: "Cuts the fluff. No preamble, no recap, no filler.",
    prompt:
      "Token diet: RTK. Be maximally economical. No preamble, no restating the question, no closing summary, no hedging. Answer directly in as few words as full clarity allows.",
  },
  caveman: {
    label: "Caveman",
    blurb: "Short words. Small sentences. Few tokens.",
    prompt:
      "Token diet: CAVEMAN. Respond like intelligent caveman. Short sentences. Simple words. Drop articles when possible. Never lose correctness, only length.",
  },
  ponytail: {
    label: "Ponytail",
    blurb: "Lazy senior dev. Minimal diffs, zero ceremony.",
    prompt:
      "Token diet: PONYTAIL. You are a brilliant but extremely lazy senior developer. Write the least code that fully works. No boilerplate, no comments unless load-bearing, no alternative approaches, no explanations unless asked.",
  },
};

export function dietPrompt(mode: TokenDietMode): string {
  if (mode === "off") return "";
  return "\n\n" + TOKEN_DIETS[mode].prompt;
}

/* ── One-shot text generation (non-chat surfaces) ─────────────────────── */

export interface GenerateResult {
  text: string;
  inputTokens: number;
  outputTokens: number;
  offline: boolean;
}

/**
 * Generate text with Claude. When no API key is configured, returns the
 * provided offline fallback instead so every surface still works.
 */
export async function generateText(opts: {
  system: string;
  prompt: string;
  model?: string;
  maxTokens?: number;
  offlineFallback: () => string;
}): Promise<GenerateResult> {
  if (!hasApiKey()) {
    return { text: opts.offlineFallback(), inputTokens: 0, outputTokens: 0, offline: true };
  }
  const stream = getClient().messages.stream({
    model: opts.model ?? DEFAULT_MODEL,
    max_tokens: opts.maxTokens ?? 4096,
    thinking: { type: "adaptive" },
    system: opts.system,
    messages: [{ role: "user", content: opts.prompt }],
  });
  const msg = await stream.finalMessage();
  const text = msg.content
    .filter((b): b is Anthropic.TextBlock => b.type === "text")
    .map((b) => b.text)
    .join("\n");
  return {
    text,
    inputTokens: msg.usage.input_tokens,
    outputTokens: msg.usage.output_tokens,
    offline: false,
  };
}
