# Using Quilter with Altium (and MCP)

## TL;DR

**Quilter does not currently publish an MCP server.** As of July 2026 there is no
Quilter connector in the MCP registry, no `quilter-mcp` package on PyPI or npm, and
no MCP server in Quilter's public documentation or GitHub presence.

Quilter's Altium integration works through **native file exchange** instead: you
upload your Altium project to the Quilter web app, its physics-driven AI does the
component placement and routing, and it hands back completed layouts in native
Altium format. No plugin or MCP server is required for that flow.

What *does* exist on the MCP side is a community **Altium MCP server** that lets
Claude drive a live Altium Designer instance. This repo is pre-configured for it
(see `.mcp.json`), so the practical setup is:

- **Quilter** = the autorouting/placement engine, used via [quilter.ai](https://www.quilter.ai)
- **Altium MCP server** = lets Claude inspect and manipulate the design in Altium
  before/after Quilter does the layout

---

## Part 1 — Quilter + Altium workflow (no MCP needed)

1. Finish your schematic in Altium Designer and define the board outline and
   layer stackup in the PCB document.
2. Sign in at [quilter.ai](https://www.quilter.ai) and upload the Altium project
   (Quilter reads native Altium files directly).
3. Quilter generates multiple complete placement + routing candidates and
   validates them against physics (DRC, clearances, etc.).
4. Download the result — it comes back as a **native Altium project**, so you
   open it in Altium Designer and review/edit as usual.

## Part 2 — Altium MCP server for Claude

The community server is
[`coffeenmusic/altium-mcp`](https://github.com/coffeenmusic/altium-mcp). It
bridges Claude to a running Altium Designer instance via Altium's DelphiScript
API.

**Requirements**

- Windows (it uses `pywin32` and drives the Altium desktop app — it cannot run
  in a cloud/Linux session)
- Altium Designer installed under `C:\Program Files\Altium\AD*` (auto-detected;
  highest version wins)
- Python 3.10+

**Option A — Claude Desktop (easiest)**

1. Download `altium-mcp.dxt` from the
   [releases page](https://github.com/coffeenmusic/altium-mcp/releases).
2. In Claude Desktop: `File > Settings > Extensions > Advanced > Install Extension…`
   and select the `.dxt` file. No manual JSON config needed.

**Option B — Claude Code (this repo's `.mcp.json`)**

1. On your Windows machine, clone the server:

   ```powershell
   git clone https://github.com/coffeenmusic/altium-mcp C:\tools\altium-mcp
   ```

2. This repo's `.mcp.json` already points at `C:\tools\altium-mcp\start_server.py`
   (the entry point bootstraps its own virtual environment). If you cloned it
   somewhere else, update the path in `.mcp.json`.
3. Open this repo in Claude Code on that machine and approve the `altium` MCP
   server when prompted. Verify with `/mcp`.

**What the server can do:** query component designators/properties/pins, create
schematic symbols and PCB footprints, manage layer visibility and net classes,
move components, run output jobs, and duplicate layouts.

**Known limitation:** the project's own docs note that having Claude *place*
components on the PCB works poorly — which is exactly the gap Quilter fills.

## Part 3 — Combined workflow

1. Use Claude + the Altium MCP server to prep the design: check the schematic,
   generate/verify footprints, set up net classes and rules.
2. Send the Altium project through Quilter for placement and routing (Part 1).
3. Bring the routed board back into Altium and use Claude + MCP for post-layout
   checks and documentation output jobs.

## If you specifically need a Quilter MCP server

Ask Quilter support (via [quilter.ai](https://www.quilter.ai)) whether an MCP
server or public API is on their roadmap — this doc reflects what was publicly
available in July 2026. If they ship one, add it alongside `altium` in
`.mcp.json`.
