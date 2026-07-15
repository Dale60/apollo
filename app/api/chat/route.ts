/* POST /api/chat — Hermes Apollo streaming chat endpoint.
   Accepts { sessionId?, agentId?, message, model? } and responds with an
   SSE stream: meta → delta* → done (or error). Live via Anthropic when a
   key is configured; simulated word-by-word stream otherwise. */

import { NextResponse } from "next/server";
import { mutateDb, uid, now, pushActivity, pushUsage } from "@/lib/store";
import { getClient, hasApiKey, dietPrompt, MODELS, DEFAULT_MODEL } from "@/lib/anthropic";

export const dynamic = "force-dynamic";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

function offlineReply(message: string): string {
  const gist = message.length > 140 ? message.slice(0, 140).trimEnd() + "…" : message;
  return [
    "Running in **offline mode** — no `ANTHROPIC_API_KEY` is configured, so this reply is simulated locally.",
    "",
    `I read your message as: "${gist}"`,
    "",
    "I understand what you're after, and once I'm live I'll answer it properly. Meanwhile the rest of the OS still works:",
    "",
    "- This session is saved to the local database, so nothing is lost.",
    "- \"Log to memory\" still writes the full transcript into the vault.",
    "- Every other module keeps functioning without a key.",
    "",
    "To bring me fully online, set `ANTHROPIC_API_KEY` in `.env.local` and restart the dev server — then just send your message again.",
  ].join("\n");
}

export async function POST(req: Request) {
  let body: Record<string, unknown> = {};
  try {
    body = (await req.json()) as Record<string, unknown>;
  } catch {
    // fall through to validation
  }

  const message = typeof body.message === "string" ? body.message.trim() : "";
  if (!message) {
    return NextResponse.json({ error: "message is required" }, { status: 400 });
  }
  const agentId =
    typeof body.agentId === "string" && body.agentId.trim() ? body.agentId.trim() : "apollo";
  const requestedModel = typeof body.model === "string" ? body.model : "";
  const requestedSession = typeof body.sessionId === "string" ? body.sessionId : "";

  // Find-or-create the session, append the user message, mark the agent busy.
  const prep = await mutateDb((db) => {
    let session = requestedSession
      ? db.sessions.find((s) => s.id === requestedSession)
      : undefined;
    if (!session) {
      const t = now();
      session = {
        id: uid(),
        title: message.slice(0, 40),
        agentId,
        messages: [],
        createdAt: t,
        updatedAt: t,
      };
      db.sessions.unshift(session);
      db.sessions = db.sessions.slice(0, 100); // sessions must not grow unbounded
    }
    session.agentId = agentId;
    session.messages.push({ role: "user", content: message, at: now() });
    session.updatedAt = now();
    const agent = db.agents.find((a) => a.id === agentId);
    if (agent) {
      agent.status = "busy";
      agent.lastActive = now();
    }
    return {
      sessionId: session.id,
      title: session.title,
      agentName: agent?.name ?? "Hermes Apollo",
      history: session.messages.map((m) => ({ role: m.role, content: m.content })),
      settings: { ...db.settings },
    };
  });

  const model = MODELS.some((m) => m.id === requestedModel)
    ? requestedModel
    : prep.settings.model || DEFAULT_MODEL;

  const system =
    "You are Hermes Apollo, the voice agent of a local-first Agent OS — a mission-control " +
    "dashboard where a human operator commands a small fleet of AI agents. You handle both " +
    "voice and text chat, so keep replies conversational and tight; use markdown structure " +
    "only when it genuinely helps (code, steps, lists). The operator's name is " +
    `${prep.settings.operatorName || "Operator"}. Address them directly, be precise, and never pad.` +
    dietPrompt(prep.settings.tokenDiet);

  const offline = !hasApiKey();
  const encoder = new TextEncoder();
  let clientGone = false;

  const stream = new ReadableStream<Uint8Array>({
    async start(controller) {
      const send = (payload: unknown) => {
        if (clientGone) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify(payload)}\n\n`));
        } catch {
          clientGone = true;
        }
      };

      let assistantText = "";
      let inputTokens = 0;
      let outputTokens = 0;

      send({ type: "meta", sessionId: prep.sessionId, offline });

      try {
        if (offline) {
          const words = offlineReply(message).split(" ");
          for (let i = 0; i < words.length; i++) {
            if (req.signal.aborted || clientGone) break;
            const chunk = (i === 0 ? "" : " ") + words[i];
            assistantText += chunk;
            send({ type: "delta", text: chunk });
            await sleep(20);
          }
        } else {
          const apiStream = getClient().messages.stream(
            {
              model,
              max_tokens: 4096,
              thinking: { type: "adaptive" },
              system,
              messages: prep.history.map((m) => ({ role: m.role, content: m.content })),
            },
            { signal: req.signal }
          );
          for await (const event of apiStream) {
            if (event.type === "content_block_delta" && event.delta.type === "text_delta") {
              assistantText += event.delta.text;
              send({ type: "delta", text: event.delta.text });
            }
          }
          const final = await apiStream.finalMessage();
          inputTokens = final.usage.input_tokens;
          outputTokens = final.usage.output_tokens;
        }

        // Persist the assistant turn, record usage, restore the agent.
        await mutateDb((db) => {
          const session = db.sessions.find((s) => s.id === prep.sessionId);
          if (session && assistantText) {
            session.messages.push({ role: "assistant", content: assistantText, at: now() });
            session.updatedAt = now();
          }
          // Offline replies cost nothing — don't pollute the usage log
          // (and evict real spend events) with 0/0 rows.
          if (!offline) pushUsage(db, agentId, inputTokens, outputTokens, "Apollo chat");
          const agent = db.agents.find((a) => a.id === agentId);
          // Another stream may have re-marked the agent busy; only restore
          // from the state this request set.
          if (agent && agent.status === "busy") agent.status = "online";
          pushActivity(db, `${prep.agentName} replied in "${prep.title}"`, agentId);
        });

        send({ type: "done", usage: { inputTokens, outputTokens }, offline });
      } catch (err) {
        const msg =
          err instanceof Error && err.message ? err.message : "Chat stream failed unexpectedly";
        send({ type: "error", message: msg });
        // Best-effort: keep any partial reply and always restore agent status.
        try {
          await mutateDb((db) => {
            const session = db.sessions.find((s) => s.id === prep.sessionId);
            if (session && assistantText) {
              session.messages.push({ role: "assistant", content: assistantText, at: now() });
              session.updatedAt = now();
            }
            const agent = db.agents.find((a) => a.id === agentId);
            if (agent && agent.status === "busy") agent.status = "online";
            pushActivity(
              db,
              `${prep.agentName} chat interrupted: ${msg.slice(0, 80)}`,
              agentId
            );
          });
        } catch {
          // db restore is best-effort; nothing more we can do mid-stream
        }
      } finally {
        clientGone = true;
        try {
          controller.close();
        } catch {
          // already closed
        }
      }
    },
    cancel() {
      clientGone = true;
    },
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream; charset=utf-8",
      "Cache-Control": "no-cache, no-transform",
      Connection: "keep-alive",
      "X-Accel-Buffering": "no",
    },
  });
}
