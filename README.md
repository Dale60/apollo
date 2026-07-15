# Apollo — Agent OS

A **local-first agent operating system**: one dashboard where all your AI agents work, build, learn and grow together. Inspired by the "Claude Agent OS" workflow — swap models in and out, keep the system.

![stack](https://img.shields.io/badge/Next.js-16-black) ![stack](https://img.shields.io/badge/Tailwind-v4-38bdf8) ![stack](https://img.shields.io/badge/Claude-Opus%204.8-4fe3c1)

## What's inside

| Module | What it does |
| --- | --- |
| **Command Deck** | Mission control: every agent's desk, status lights, versions, endpoints, token monitor, to-do list, goals, journal and a live activity feed. |
| **Apollo** | Voice-activated chat agent. Talk (Web Speech API) or type; replies stream in real time and can be spoken aloud. Sessions are saved and can be logged into the memory vault in one click. |
| **Oracle** | Pulls the latest trending AI signals (Hacker News feed, with an offline cached fallback). Every headline has one-click *Draft blog / Draft socials* buttons wired into the Content Factory. |
| **Astros** | Keyword ideas engine. Watch keywords, scan for fresh content angles, then jump straight to a video script or blog draft. |
| **Missions** | A Plan → Build → Review → Ship kanban for your agent teams, with drag & drop and per-card agent assignment. Shipped missions are logged to memory automatically. |
| **Content Factory** | One topic in — finished content out: blog posts, social drafts, video scripts, research briefs. Publish, export as markdown, or log to the vault. |
| **Memory Galaxy** | An Obsidian-compatible markdown vault (`vault/*.md`) rendered as a galaxy — every star is a memory, every line a `[[wiki link]]`. Log today's work and today's lessons so tomorrow's system is smarter. |
| **Agent Fleet** | The model layer (frontier + free) and the agent registry: status, endpoints, token usage, hide/show, recruit new agents. |
| **Settings** | Token diet (RTK · Caveman · Ponytail), model selection, voice options, operator identity. |

## Quick start

```bash
npm install
npm run dev
# open http://localhost:3000
```

The OS runs fully **offline by default** — every module works with graceful fallbacks and clearly labels itself `OFFLINE`.

To turn on live Claude generation (chat, ideas, content):

```bash
ANTHROPIC_API_KEY=sk-ant-... npm run dev
```

## How it's built

- **Next.js 16 (App Router) + React 19 + Tailwind v4**, TypeScript throughout. No UI kit — a small hand-rolled design system (`components/ui.tsx`).
- **Local-first storage.** All OS state lives in `data/os.json` (agents, missions, ideas, content, sessions, usage, activity). The memory vault is plain markdown in `vault/` — open it directly in Obsidian.
- **Claude integration** via `@anthropic-ai/sdk` (`lib/anthropic.ts`): streaming chat with adaptive thinking, one-shot generation for the Factory/Astros, and token usage attribution per agent.
- **Token diet** modes are system-prompt transformations applied to every live generation:
  - **RTK** — cuts the fluff: no preamble, no recap, no filler.
  - **Caveman** — short words, small sentences, few tokens.
  - **Ponytail** — a lazy senior dev: minimal code that fully works, zero ceremony.

## Philosophy

> Models come and go. **The system is what lasts.** Swap models in, swap models out — your memory, missions and content loop stay, and they get better every day.

`data/` and `vault/` are gitignored: they're *your* OS state, not the app's source.
