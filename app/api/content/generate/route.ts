/* /api/content/generate — the Content Factory production line.
   POST { kind, topic, title?, context? } → { item: ContentItem, offline }.
   One topic in, one finished piece out: blog post, social batch, video
   script or research brief. Live via Claude when ANTHROPIC_API_KEY is set;
   otherwise returns a well-structured offline template so the module
   always works. */

import { NextResponse } from "next/server";
import { mutateDb, readDb, uid, now, pushActivity, pushUsage } from "@/lib/store";
import { generateText, DEFAULT_MODEL } from "@/lib/anthropic";
import type { ContentItem, ContentKind } from "@/lib/types";

const KINDS: ContentKind[] = ["blog", "social", "video-script", "research"];

const SYSTEM_BASE =
  "You are the Content Factory of Agent OS — mission control for a solo creator. " +
  "Write in a direct, punchy creator voice: short sentences, concrete claims, zero " +
  "corporate filler, no hedging. Output clean markdown only — no preamble, no " +
  "meta-commentary, and never wrap the whole piece in a code fence.";

const KIND_SPECS: Record<ContentKind, string> = {
  blog:
    "Produce a ~700-word SEO-aware blog post. Structure: a hook intro (2-3 sentences " +
    "that earn the next paragraph), 3-5 H2 sections (##) that each deliver one idea " +
    "with actionable specifics, an H2 'Takeaways' section with a tight bullet list, " +
    "and a one-line CTA outro. Work the topic phrase naturally into headings for SEO " +
    "without keyword stuffing.",
  social:
    "Produce exactly 5 platform-ready social posts, numbered 1 through 5 (use '## 1 — " +
    "<angle>' style headings). Each post: a scroll-stopping hook line in bold, then " +
    "2-3 punchy sentences, then a single row of 3-5 relevant hashtags. Vary the " +
    "angles across the five: contrarian take, data point, mini-story, how-to, hot question.",
  "video-script":
    "Produce a YouTube video script with these ALL-CAPS H2 sections: HOOK (first 15 " +
    "seconds, pattern interrupt), INTRO (what the viewer gets and why to stay), then " +
    "3-4 CHAPTER sections ('## CHAPTER 1 — <name>') each with talking points as " +
    "bullets, then '## OUTRO + CTA'. Sprinkle [b-roll: ...] cues throughout where " +
    "visuals should cut in.",
  research:
    "Produce a structured research brief with exactly these H2 sections: Executive " +
    "summary (3 bullets), What's happening, Why it matters, Key players (bulleted, " +
    "one-line descriptions), Open questions (bulleted), Sources to check (bulleted " +
    "publication/community names — never fabricate URLs).",
};

function buildPrompt(topic: string, title: string, context: string): string {
  const lines = [`Topic: ${topic}`, `Working title (use it or sharpen it): ${title}`];
  if (context) lines.push(`Extra context from the operator: ${context}`);
  lines.push("", "Write the piece now.");
  return lines.join("\n");
}

function deriveTitle(topic: string): string {
  const t = topic.trim().replace(/\s+/g, " ");
  return (t.charAt(0).toUpperCase() + t.slice(1)).slice(0, 120) || "Untitled piece";
}

/* ── Offline templates ─────────────────────────────────────────────────── */

const OFFLINE_MARK =
  "> OFFLINE DRAFT — connect ANTHROPIC_API_KEY for live generation. " +
  "The structure below is production-ready; fill in the bracketed lines.";

function hashtag(topic: string): string {
  return topic.replace(/[^a-z0-9]+/gi, "").toLowerCase().slice(0, 24) || "agentos";
}

function blogTemplate(topic: string, title: string): string {
  return [
    OFFLINE_MARK,
    "",
    `# ${title}`,
    "",
    `${topic} is moving faster than the write-ups about it. Here is the short version — what actually changed, why it matters this quarter, and exactly what to do about it.`,
    "",
    `## Why ${topic} matters right now`,
    "[Two or three sentences on the shift that makes this urgent — a release, a price change, a behavior change.]",
    "",
    `## What most people get wrong about ${topic}`,
    "[Name the common mistake, then flip it. One concrete example beats three abstractions.]",
    "",
    "## The playbook",
    "- [Step 1 — the smallest move that produces a visible result today]",
    "- [Step 2 — the habit that compounds week over week]",
    "- [Step 3 — the one number to measure so you know it's working]",
    "",
    "## Takeaways",
    `- ${topic} rewards operators who ship small and iterate fast.`,
    "- [One takeaway pulled from the playbook above]",
    "- [One warning worth repeating]",
    "",
    "**Try it today:** pick one step from the playbook, run it for 20 minutes, and log what happened.",
  ].join("\n");
}

function socialTemplate(topic: string): string {
  const tag = hashtag(topic);
  return [
    OFFLINE_MARK,
    "",
    "## 1 — Contrarian take",
    `**Everyone is overcomplicating ${topic}.**`,
    "The winners are doing one boring thing consistently. [Name the boring thing.] Start there, skip the rest.",
    `#${tag} #contrarian #buildinpublic`,
    "",
    "## 2 — Data point",
    `**One number changed how I think about ${topic}.**`,
    "[Drop the stat and its source.] That gap is the whole opportunity. Most people never look at it.",
    `#${tag} #data #ai`,
    "",
    "## 3 — Mini-story",
    `**A week ago I knew nothing about ${topic}. Then this happened.**`,
    "[Two sentences: the small experiment you ran and the surprising result.] Total cost: one evening.",
    `#${tag} #learninpublic #experiment`,
    "",
    "## 4 — How-to",
    `**The 3-step ${topic} setup nobody shows you:**`,
    "[Step one.] [Step two.] [Step three.] That's it — everything else is decoration.",
    `#${tag} #howto #productivity`,
    "",
    "## 5 — Hot question",
    `**Honest question about ${topic}:**`,
    "[Ask the question your audience argues about in private.] Wrong answers only encouraged. I'll share mine in the replies.",
    `#${tag} #discussion #ai`,
  ].join("\n");
}

function videoScriptTemplate(topic: string, title: string): string {
  return [
    OFFLINE_MARK,
    "",
    `# ${title}`,
    "",
    "## HOOK",
    `[Cold open, 10-15s] "Most people are using ${topic} completely wrong — and it's costing them hours every single week."`,
    "[b-roll: fast cuts of the finished result, best moment first]",
    "",
    "## INTRO",
    `In the next few minutes: what ${topic} actually is, the mistake almost everyone makes, and the exact setup I use daily. Stay to the end for the one tweak that changed everything.`,
    "[b-roll: talking head, then screen zoom into the dashboard]",
    "",
    "## CHAPTER 1 — The core idea",
    `- [Define ${topic} in one sentence a beginner can repeat]`,
    "- [The before/after: what life looks like without it vs with it]",
    "- [One concrete example with real numbers]",
    "[b-roll: whiteboard sketch or on-screen diagram]",
    "",
    "## CHAPTER 2 — The common mistake",
    "- [Name the trap and why smart people still fall into it]",
    "- [Show the failure mode on screen]",
    "[b-roll: screen recording of the mistake happening]",
    "",
    "## CHAPTER 3 — The setup, step by step",
    "- [Step 1 with the exact clicks/commands]",
    "- [Step 2 — where people usually stall, and the shortcut]",
    "- [Step 3 — how to verify it worked]",
    "[b-roll: full-screen capture, keystrokes visible]",
    "",
    "## OUTRO + CTA",
    `Quick recap: [three-beat summary]. If this saved you time, the next video shows how I take ${topic} even further — it's on screen now. Subscribe so the next one finds you.`,
    "[b-roll: end card, next-video thumbnail]",
  ].join("\n");
}

function researchTemplate(topic: string, title: string): string {
  return [
    OFFLINE_MARK,
    "",
    `# ${title}`,
    "",
    "## Executive summary",
    `- ${topic} is drawing real attention; the signal is stronger than the hype cycle suggests.`,
    "- [The single most decision-relevant fact discovered so far]",
    "- [The recommended next action in one line]",
    "",
    "## What's happening",
    `[Two short paragraphs: the current state of ${topic}, what changed recently, and the timeline that got us here.]`,
    "",
    "## Why it matters",
    "[Who is affected, what breaks or improves, and the window of opportunity. Be specific about second-order effects.]",
    "",
    "## Key players",
    "- [Player 1 — one line on their position and incentive]",
    "- [Player 2 — one line on their position and incentive]",
    "- [Player 3 — the underdog or open-source alternative]",
    "",
    "## Open questions",
    "- [The question that decides whether this is durable or a fad]",
    "- [The technical unknown]",
    "- [The economic unknown — who pays, and how much]",
    "",
    "## Sources to check",
    "- Hacker News threads and Show HN launches on the topic",
    "- Official docs, changelogs and engineering blogs of the key players",
    "- Community pulse: relevant subreddits, Discord servers, X lists",
  ].join("\n");
}

function offlineBody(kind: ContentKind, topic: string, title: string): string {
  switch (kind) {
    case "blog":
      return blogTemplate(topic, title);
    case "social":
      return socialTemplate(topic);
    case "video-script":
      return videoScriptTemplate(topic, title);
    case "research":
      return researchTemplate(topic, title);
  }
}

/* ── Handler ───────────────────────────────────────────────────────────── */

/** POST /api/content/generate { kind, topic, title?, context? } → { item, offline } */
export async function POST(req: Request) {
  const body = (await req.json().catch(() => ({}))) as Record<string, unknown>;
  const kindRaw = typeof body.kind === "string" ? body.kind : "";
  const topic =
    typeof body.topic === "string" ? body.topic.trim().replace(/\s+/g, " ").slice(0, 300) : "";
  const givenTitle = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
  const context = typeof body.context === "string" ? body.context.trim().slice(0, 2000) : "";

  if (!KINDS.includes(kindRaw as ContentKind)) {
    return NextResponse.json(
      { error: 'kind must be "blog", "social", "video-script" or "research"' },
      { status: 400 }
    );
  }
  if (!topic) {
    return NextResponse.json({ error: "topic is required" }, { status: 400 });
  }

  const kind = kindRaw as ContentKind;
  const title = givenTitle || deriveTitle(topic);

  const settingsDb = await readDb();
  const model = settingsDb.settings.model || DEFAULT_MODEL;

  let text = "";
  let inputTokens = 0;
  let outputTokens = 0;
  let offline = true;

  try {
    const result = await generateText({
      system: SYSTEM_BASE + "\n\n" + KIND_SPECS[kind],
      prompt: buildPrompt(topic, title, context),
      model,
      maxTokens: 4096,
      offlineFallback: () => offlineBody(kind, topic, title),
    });
    text = result.text;
    inputTokens = result.inputTokens;
    outputTokens = result.outputTokens;
    offline = result.offline;
  } catch (err) {
    const msg = err instanceof Error && err.message ? err.message : "content generation failed";
    await mutateDb((db) => {
      pushActivity(db, `Factory run failed (${kind}): ${msg.slice(0, 80)}`, "claude");
    });
    return NextResponse.json({ error: msg }, { status: 502 });
  }

  // Last-resort safety: a live call that returned nothing still yields a draft.
  const finalBody = text.trim() || offlineBody(kind, topic, title);

  const item: ContentItem = {
    id: uid(),
    kind,
    topic,
    title,
    body: finalBody,
    createdAt: now(),
    agentId: "claude",
    status: "draft",
  };

  await mutateDb((db) => {
    db.content.unshift(item);
    db.content = db.content.slice(0, 300);
    if (!offline) pushUsage(db, "claude", inputTokens, outputTokens, "Factory: " + kind);
    pushActivity(db, `Factory drafted a ${kind}: ${item.title}`, "claude");
  });

  return NextResponse.json({ item, offline });
}
