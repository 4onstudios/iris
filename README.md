# AIRIS ✨

**The AI-native coding workspace that puts you in control.**

AIRIS is a **privacy-first AI coding workspace** that combines intelligent code assistance with smart cost optimization. Powered by large language models, semantic caching, and knowledge graphs—with full support for your own API keys.

## 🚀 Quick Start

**Try it now (2 minutes):**

| Browser | Desktop |
|---------|---------|
| Visit [airis.4onstudios.com](https://airis.4onstudios.com/) | [Download for Mac/Windows/Linux](https://github.com/4onstudios/iris/releases) |
| No installation needed | Native desktop app |
| Works instantly | Native performance |

Then: **Settings → API Keys** → add your OpenAI/Anthropic/Google key → start coding

## 📚 Documentation & Resources

- **[CONTRIBUTING.md](CONTRIBUTING.md)** — How to contribute (setup, PR guide, areas we need help)
- **[docs/](docs/)** — Full documentation & guides
- **[discussions](https://github.com/4onstudios/iris/discussions)** — Ask questions, share ideas
- **[issues](https://github.com/4onstudios/iris/issues)** — Report bugs, request features

**Feedback?** Star ⭐ the repo if you find AIRIS useful, or [open an issue](https://github.com/4onstudios/iris/issues/new) to share your experience.

### Desktop chat terminals

Chat-approved commands use a dedicated terminal shell for each chat session and
workspace. Manual terminal tabs remain separate. The chat waits for the shell's
actual command-completion signal and exit code, including for quiet or
long-running commands; an output-observation timeout does not interrupt the
command. Switching terminal tabs or hiding the terminal panel does not stop
completion tracking.

Use **Stop** to request interruption. If the command ignores the interruption,
its terminal remains reserved and shows a stopping state; close that terminal
to terminate it before running another command there. Interactive input is
available in a chat terminal while its command is running; use a manual tab for
new manual commands. Switching chat sessions still cancels the active chat run.
Commands such as development servers keep running until stopped rather than
being silently treated as completed. Provider-managed ACP commands retain their
provider's execution policy; stream heartbeats keep quiet ACP turns connected
without reporting artificial command completion.

### Optional AHP connection

Iris includes the official `@microsoft/agent-host-protocol` client SDK.
The existing local ACP/SSE chat flow remains the default. In desktop builds,
open **Settings > AHP**, enter the host URL and optional provider ID, and select
**Connect AHP**. Iris verifies the protocol handshake before saving the connection
and routing subsequent chat requests through it. **Disconnect** restores local
ACP. Failed connection attempts leave the previous selection unchanged.
The connection is stored server-side in `~/.iris/ahp-connection.json` with
owner-only permissions; URLs containing tokens are masked in Settings.

Alternatively, set the environment when launching the desktop development app:

```sh
IRIS_AHP_URL=ws://127.0.0.1:8765/ahp IRIS_AHP_PROVIDER=iris npm run tauri:dev
```

This command launches Iris and its authenticated desktop agent service connected
to an existing AHP host; it does not start the host itself. AHP chat requires the
desktop service's loopback connection and per-launch token. Standalone,
non-bundled `npm start` rejects AHP turns with HTTP 403, including connections
selected through environment variables or saved Settings. Local ACP is unchanged.
The web Settings reference also covers both connection methods at
`/docs/settings-reference#ahp-connections`.

`IRIS_AHP_PROVIDER` is optional and overrides the provider ID sent to the host;
otherwise Iris sends the selected agent ID (`iris` or `codex`). The host must
already expose that provider, for example through an ACP-to-AHP gateway running
`iris-agent --acp`. This integration is an AHP client, not an AHP server.
For desktop use, supply these variables to the agent service process. An explicit
`IRIS_AHP_URL` takes precedence over the saved connection and makes the Settings
form read-only until that environment override is removed and the service restarted.
Remote hosts require `wss://`; plaintext `ws://` is restricted to loopback.
Configure host authentication on the connection as supported by your host,
and treat URLs containing access tokens as secrets.

The adapter preserves the existing SSE UI, streams text/reasoning and host-run
tool activity, and reuses host sessions by endpoint, provider, workspace, chat,
and model. The selected model ID is sent with each message and must be supported
by the host. Workspace paths must be valid on the host. API keys, local MCP
configuration, context-window overrides, and approval-bypass settings are not
forwarded; configure the remote runtime on its host. The enriched prompt still
contains the workspace context selected for chat, so connect only to trusted hosts.

This initial integration does not include AHP session browsing, automatic
reconnect/replay, background turns, file/terminal channels, client-executed tools,
or interactive approval/input controls. Requests needing approval or interactive
input fail explicitly instead of being auto-approved. Stopping or disconnecting
the UI cancels its turn; requests time out after ten minutes. Host failures do not
silently retry through ACP. To restore the default flow, remove any environment
override and disconnect the saved host in Settings. The explicitly selected
legacy API flow is unchanged.

### Agent token budgets

Iris delegates input and output token budgeting to `iris-agent`. For OpenRouter
models, the runtime discovers provider context and completion limits, reserves
output headroom, and trims conversation history to the effective input allowance.
For the Iris ACP agent, the selected model's known context window is forwarded
as `--context-window` (including K/M labels converted to token counts and capped
at the runtime's 1M-token maximum). Values below 8K are rejected. The local
ACP runner applies it to the runtime and enables thread-scoped observational
memory, using the selected model to summarize older history. This matches the
`iris-agent` CLI behavior regardless of the **Compress Long Chats** toggle;
the observational model/scope settings apply to the non-ACP chat path.
Unknown context windows are omitted; agent-managed runtimes such as Codex keep
their own budgets.
Changing the context window starts a separate ACP runtime rather than reusing one
with an outdated budget.

Iris does not inject an automatic `IRIS_AGENT_INPUT_TOKEN_LIMIT`, which would
bypass model discovery and reduce the runtime's output allowance.

An explicitly configured `IRIS_AGENT_INPUT_TOKEN_LIMIT` still passes through
unchanged as an operator input cap. With a context window, the runtime still
reserves output headroom and respects discovered provider limits. Leave the
environment override unset for automatic model-aware budgeting. Restart the
app/agent service and start a new chat after changing runtime environment settings.

MCP configuration continues to reach Iris through its launch environment and
other ACP agents through session MCP settings. The `iris-agent` 0.6 runtime
handles JSON Schema 2019-09 and 2020-12 tool schemas and rejects invalid tool
arguments before execution. OAuth authorization across the editor-service/ACP
process boundary is not yet supported; use public servers or explicit access
tokens for ACP tools. Browser OAuth sign-in in Settings does not authorize the
separate ACP child process.

## Why AIRIS?

- 💰 **70-90% potential cost savings** - Intelligent token optimization through semantic caching and knowledge graphs
- 🔐 **Privacy by default** - BYOK model: your keys, your billing, your data (no intermediaries)
- 🎯 **Full control** - Multi-model support with enterprise API key management
- ⚡ **Works instantly** - Browser-based (no install) or desktop app (Mac/Windows/Linux)
- 🏢 **Enterprise-ready** - Multi-model support (GPT-4o, Claude, Gemini), team controls, security-first design

AIRIS is your solution if you want AI assistance without the AI bill bloat—or if your organization requires control over API keys and provider billing.

**Enterprise-ready BYOK:** configure provider keys in **Settings -> API Keys**.

![AIRIS Workspace](public/images/deskweb.png)

## 📸 App Screenshots

| Main Workspace                            | Workflow                                     |
| ----------------------------------------- | -------------------------------------------- |
| ![Chat Interface](public/images/chat.png) | ![Workflow View](public/images/workflow.png) |

| Models                                       | API Keys                               |
| -------------------------------------------- | -------------------------------------- |
| ![Model Selection](public/images/models.png) | ![API Keys](public/images/apikeys.png) |

| Privacy                                        | Diff Review                                 |
| ---------------------------------------------- | ------------------------------------------- |
| ![Privacy Settings](public/images/privacy.png) | ![Diff Review](public/images/debug.png)     |

## 🎯 What is AIRIS?

AIRIS is an **AI-native coding workspace** built for developers and enterprise teams who demand privacy, control, and cost efficiency. It combines an intelligent code assistant with smart token optimization—all with your own API keys.

**Your code, your keys, your control.** AIRIS uses a Bring Your Own Key (BYOK) model, so you maintain full control over your LLM provider, billing, and data—no shared platform keys, no vendor lock-in.

Whether you're coding solo or managing a team, AIRIS delivers:
- **Smart token optimization** - Knowledge graphs and caching reduce repetitive context transmission
- **Multi-model support** - OpenAI, Anthropic, Google, Ollama, OpenRouter all supported
- **Privacy-first design** with full BYOK enterprise support
- **Zero installation friction** (works instantly in browser or desktop)

## ✨ Key Features

### 💰 Cost-Efficient AI Assistance

- **Smart context selection** - Only relevant code sent to AI models, reducing token waste
- **LRU caching strategy** - Frequently used contexts stay in cache across sessions
- **Knowledge graph relationships** - Understand code dependencies for better context
- **Estimated cost reduction** - 70-90% fewer tokens through intelligent optimization

### 🔐 Full Control & Privacy

- **Bring Your Own Key (BYOK)** - Use your organization's OpenAI, Anthropic, or Google accounts
- **Multi-model support** - Switch between GPT-4o, Claude, Gemini anytime
- **Your billing, your control** - No platform markup, no shared keys, no vendor lock-in
- **Enterprise compliance** - Team-scoped API keys, audit logs, security-first design
- **Desktop key sync** - Desktop app stores credentials locally only (never sent to cloud)

### 📊 Smart Context Selection

- **Knowledge graph** - Internally indexes files, functions, imports for smart context decisions
- **LRU caching strategy** - Frequently used contexts stay in cache across requests
- **Intelligent filtering** - Only relevant code sent to AI models, reducing token waste
- **Semantic analysis** - Pattern detection to understand code structure and relationships

### 🤖 Intelligent Code Assistance

- **AI-powered refactoring** - Context-aware suggestions and multi-step code transformations
- **Autonomous task execution** - Multi-step operations with progress tracking
- **LSP integration** - Native code completion, go-to-definition, find references
- **Semantic analysis** - Pattern detection and code structure understanding
- **API-based agent** - Clean separation enables integration with external tools

### 🌐 Works Anywhere, No Setup Required

- **Browser Mode** - Start instantly at [airis.4onstudios.com](https://airis.4onstudios.com/)
  - No installation needed
  - Permission-based file access via File System Access API
  - IndexedDB caching for offline work

- **Native Desktop App** - Download Tauri app for Mac, Windows, Linux
  - macOS, Windows, Linux support
  - Direct file system access
  - Works offline for file browsing and editing (AI requires internet)
  - ~100x smaller than traditional Electron apps

## 🏢 Enterprise BYOK & Security

AIRIS is built for enterprise teams using a **Bring Your Own Key (BYOK)** model.

- **Your keys, your control** - API keys stay under your organization's ownership and rotation policy
- **Your provider billing** - Usage is billed directly to your OpenAI, Anthropic, or Google account
- **No shared platform key requirement** - Teams can use existing compliance and key-management workflows
- **Desktop-safe key sync** - In Tauri desktop mode, saved keys are synced to the local desktop sidecar only
- **Terminal link safety option** - Terminal file links use Cmd/Ctrl+click and can be restricted to workspace-only paths in Settings

### Terminal File Link Scope

In **Settings -> Agent -> Terminal Links: Allow Outside Workspace**, you can control whether terminal-discovered file links may open files outside the active workspace.

- Enabled: Cmd/Ctrl+click can open any absolute path shown in terminal output.
- Disabled: file explorer workspace boundary checks are enforced.

### Configure BYOK in Settings

Set provider keys in the app under **Settings → API Keys**.

- `OPENAI_API_KEY`
- `ANTHROPIC_API_KEY`
- `GOOGLE_GENERATIVE_AI_API_KEY`
- `OPENROUTER_API_KEY` — unified gateway; select any `openrouter/<provider>/<model>` slug

### API Key Loading Architecture

```
┌─────────────────────────┬──────────────────────────┐
│      BUILD TIME         │      RUNTIME             │
├─────────────────────────┼──────────────────────────┤
│                         │                          │
│      .env file          │   Settings.tsx           │
│          ↓              │          ↓               │
│  webpack/dotenv         │ localStorage/Tauri DB    │
│          ↓              │          ↓               │
│  process.env (injected) │ User-facing Settings UI  │
│          ↓              │          ↓               │
│  mixpanel.ts            │ Component state          │
│  PaymentCard.tsx        │ agentApi functions       │
│                         │                          │
└─────────────────────────┴──────────────────────────┘
```

**Developer Keys (build-time injection from `.env`):**

- `MIXPANEL_TOKEN` → analytics initialization
- `APP_API` → backend payment API endpoint
- `APP_STRIPE_PK` → payment processor key

**User BYOK Keys (runtime from Settings):**

- User provides keys in Settings → API Keys
- Persisted to localStorage (web) or Tauri SQLite (desktop)
- Used by agent for LLM provider access

### MCP Server Configuration

AIRIS supports **Model Context Protocol (MCP) servers** for extending the coding agent with custom tools and capabilities in **desktop mode**. Configure them in **Settings → MCP Servers** (Tauri desktop app only).

#### What are MCP Servers?

MCP servers are local processes that expose tools to the AIRIS coding agent via the Model Context Protocol. They communicate over stdio and allow you to:
- Add custom tools and integrations
- Connect to external services and APIs
- Extend agent capabilities without modifying AIRIS core
- Use published MCP servers (e.g., Anthropic's official ecosystem)

#### Adding an MCP Server

For remote HTTP servers, the form includes an optional masked **Access token** field when adding or editing a server. Paste the token itself (without the `Bearer` prefix); Iris sends it in the HTTP authorization header. Manually entered tokens are saved locally with the server settings, not in an encrypted credential store. **Connect** discovers tools directly, with any configured headers, including for public servers and servers using API keys. Use **Sign in with OAuth** for browser-based authorization. URL and custom-header edits are saved when the field loses focus; invalid URLs stay in the form for correction without replacing the saved URL. The JSON editor continues to accept HTTP headers, including custom authentication schemes; bearer headers imported from JSON appear in the masked token field.

Each MCP server configuration requires:

| Field | Description | Example |
|-------|-------------|---------|
| **Name** | Display name in the settings UI | `Filesystem MCP` |
| **Command** | Executable name or full path | `npx` or `/usr/local/bin/python3` |
| **Args** | Arguments passed to the command | `["-y", "@modelcontextprotocol/server-filesystem"]` |
| **Environment** | Optional env variables (key=value pairs) | `NODE_ENV=production` |
| **Enabled** | Toggle server on/off | checkbox |

#### Common Examples

**Anthropic Filesystem Server:**
```
Name: Filesystem
Command: npx
Args: -y @modelcontextprotocol/server-filesystem
Environment: (none)
```

**Python-based Server:**
```
Name: My Python Server
Command: python3
Args: /path/to/server.py
Environment: PYTHONPATH=/path/to/lib
```

**Custom Script:**
```
Name: Custom Tool
Command: /usr/local/bin/my-tool
Args: --config /etc/myconfig.json
Environment: API_KEY=your_key
```

#### Editing as JSON (Developer → Edit Config)

If you already have an MCP config in the standard `mcpServers` JSON format (the same shape used by Claude Desktop / VS Code's "Developer → Edit Config"), you don't need to re-enter it field by field. In **Settings → MCP**, click **"Edit as JSON"** to switch from the list view to a Monaco-powered JSON editor (the same editor engine VS Code uses), paste your config, and click **Save JSON**. This replaces your current MCP server list with the servers defined in the JSON.

The editor gives you:
- Syntax highlighting and inline error markers for invalid JSON
- Auto-formatting after 3 minutes of inactivity, plus a manual **Format JSON** button
- `formatOnPaste`, so pasted config is reformatted immediately

For example, to add the [Blender MCP](https://github.com/ahujasid/blender-mcp) server:

```json
{
    "mcpServers": {
        "blender": {
            "command": "uvx",
            "args": ["blender-mcp"]
        }
    }
}
```

Paste that into the JSON editor and save — AIRIS will parse it into a `blender` server with `Command: uvx` and `Args: blender-mcp`, enabled by default. You can switch back to **List** view at any time to toggle it on/off, edit fields individually, or click **Discover Tools** to verify it connects. Note that `uvx` must be installed and on your `PATH` (e.g. via [uv](https://docs.astral.sh/uv/)), and the Blender addon must be running, for the connection to succeed.

#### Create with Blender MCP

Turn AIRIS into a visual 3D copilot by connecting Blender through MCP. Ask the agent to inspect a scene, create or adjust objects, and request a viewport screenshot to review the result in the same workflow. This gives you a fast, conversational loop between your instructions, Blender tools, and visual feedback.

![Character render generated in Blender via MCP tool calls](public/images/blender-mcp-render.png)

*Example: a fully rigged, textured character generated and rendered entirely through conversational Blender MCP tool calls — no manual modeling required.*

Use a vision-capable model for screenshot-based feedback, such as GPT-5.3 Codex, Gemini, Claude, Kimi K3, or GLM-5.3 Flash. AIRIS automatically passes viewport images to supported models and safely omits them for text-only models, so a Blender screenshot cannot interrupt your session.

1. Start the Blender MCP addon and connect the `blender` server above.
2. In AIRIS, select a vision-capable model and verify the connection with **Discover Tools**.
3. Ask for a change and a viewport review, for example: “Create a low-poly scene, then show me a viewport screenshot and suggest the next lighting adjustment.”

The JSON view also works as an export: switching to it shows your current server list serialized in the same `mcpServers` shape, so you can copy it out to share or back up.

#### Testing & Discovering Tools

After adding a server:
1. Click **"Discover Tools"** to validate the connection
2. AIRIS will connect to the server and list available tools
3. If successful, you'll see the tool count and a "Connected" badge
4. If it fails, you'll see an error message (missing command, connection issue, etc.)

#### Configuration Limits

- **Max 10 servers** per workspace
- **Command length:** 300 characters
- **Argument length:** 500 characters per arg, max 40 args
- **Env variables:** max 60 variables, keys/values sanitized for safety
- **Server names:** max 100 characters

#### Environment Variable Safety

Environment variables are validated to:
- Only accept `[A-Za-z_][A-Za-z0-9_]*` key patterns (standard shell variable names)
- Prevent shell injection through special character filtering
- Allow up to 2000 characters per value for flexible configuration

#### Desktop-Only Feature

MCP servers are only available in the **Tauri desktop application**. They are not supported in the browser-based web mode. This is because MCP servers require direct process execution capabilities that are only available in the desktop environment.

- **Desktop (Tauri):** Servers run as local stdio processes with full file system access
- **Web:** MCP servers are not available (use the web mode for simpler, tool-less workflows or desktop mode if you need MCP)

### Development Environment Setup

For **non-production (dev/local)** builds, create `.env.local` to override values from `.env`:

```bash
# .env.local - local development only (git-ignored)
MIXPANEL_TOKEN=your_dev_mixpanel_token
APP_API=http://localhost:3000
APP_STRIPE_PK=pk_test_your_dev_key
```

- `.env` — committed defaults (empty values)
- `.env.local` — local overrides (git-ignored, dev/test values)
- **Both** are loaded at webpack build time via `dotenv` and injected into `process.env`

This enables developers to set local values without affecting production `.env` or committing secrets.

The agent API is provided by the local
[`@4onstudios/iris-agent`](https://github.com/4onstudios/iris-agent) package.

### Agent Stream Retry Policy (Optional)

You can configure the coding-agent stream retry processor globally with environment variables.

Add to `.env.local` (or your deployment environment):

IRIS_AGENT_STREAM_RETRY_ENABLED=true
IRIS_AGENT_STREAM_RETRY_MAX_RETRIES=5
IRIS_AGENT_STREAM_RETRY_BASE_DELAY_MS=1000
IRIS_AGENT_STREAM_RETRY_MAX_DELAY_MS=30000
IRIS_AGENT_STREAM_RETRY_UNKNOWN_ERRORS=true

Notes:

- If none of these values are set, AIRIS keeps Mastra helper defaults.
- Request-level `streamErrorRetry` values sent to `/api/agent/chat` override env defaults for that request.
- Setting `streamErrorRetry.enabled=false` disables explicit retry processors for that request/runtime configuration.

### Repo-Level Agent Config (like VS Code settings)

AIRIS supports workspace-scoped JSON config in:

- `.airis/settings.json`

You can define agent retry defaults per repository:

```json
{
  "agent": {
    "streamErrorRetry": {
      "enabled": true,
      "maxRetries": 5,
      "baseDelayMs": 1000,
      "maxDelayMs": 30000,
      "retryUnknownErrors": true
    }
  }
}
```

Precedence order for retry policy:

1. Request payload (`/api/agent/chat` -> `streamErrorRetry`)
2. Repo config (`.airis/settings.json` -> `agent.streamErrorRetry`)
3. Environment variables (`IRIS_AGENT_STREAM_RETRY_*`)
4. Mastra helper defaults

## 🤝 Contributing

We'd love your help! AIRIS is built by the community, and every contribution counts—whether it's code, ideas, bug reports, or documentation.

**Getting started is easy:**

- 👋 **First time?** Look for issues labeled [`good-first-issue`](https://github.com/4onstudios/iris/issues?q=label%3Agood-first-issue)
- 🐛 **Found a bug?** [Open an issue](https://github.com/4onstudios/iris/issues/new)
- 💡 **Have an idea?** [Start a discussion](https://github.com/4onstudios/iris/discussions/new)
- 📖 **Want to contribute?** See [CONTRIBUTING.md](CONTRIBUTING.md) for setup & guidelines

**Ways to contribute:**
- 💻 Code (features, bug fixes, performance)
- 📝 Documentation (tutorials, examples, API docs)
- 🎨 Design (UI/UX improvements)
- 🧪 Testing (test coverage, edge cases)
- 🤖 MCP Servers (create integrations)

## 💬 Community

- **Discussions** — [Ask questions, share ideas](https://github.com/4onstudios/iris/discussions)
- **Issues** — [Report bugs, request features](https://github.com/4onstudios/iris/issues)
- **Roadmap** — [See what's planned](https://github.com/4onstudios/iris/projects)

## Attribution

AIRIS is open source and distributed under the ISC license.

Please retain attribution to **4ON STUDIOS LTD (Company No. 11623192)** in source distributions and derivative project documentation where reasonably practical.

See [COPYRIGHT.md](COPYRIGHT.md) for the full attribution notice.

## 🏗️ Architecture

### Event Bus System

Decoupled component communication via events:

- File operations (open, close, save)
- Code changes and suggestions
- Chat interactions
- Agent task execution
- Cache hits and misses

### Chat Flow (SSE)

The chat pipeline uses server-sent events (SSE) to stream thought and response tokens, plus tool lifecycle updates, back to the UI in real time.

```mermaid
flowchart TD
  A[User submits prompt in Chat UI] --> B[POST /api/agent]
  B --> C[Server starts SSE stream]
  C --> D[Client reads stream chunks]
  D --> E{Event type}

  E -->|thought_delta| F[Append thinking text]
  E -->|text_delta| G[Append assistant response text]
  E -->|tool_call| H[Show tool invocation state]
  E -->|tool_result| I[Merge tool result into turn]
  E -->|tool_suspended| J[Track suspended tool payload]
  E -->|done| K[Finalize payload and stop streaming]
  E -->|error| L[Surface stream error]

  F --> D
  G --> D
  H --> D
  I --> D
  J --> D

  D --> M{Read timeout?}
  M -->|No| D
  M -->|Yes + partial data| N[Return partial completion fallback]
  M -->|Yes + no data| O[Throw timeout error]
  K --> P[Render completed assistant message]
  N --> P
  L --> Q[Render failure state]
  O --> Q
```

### Storage Layers: Tauri SQL vs SQLite

In this project, Tauri SQL and SQLite are related but not the same thing:

- SQLite is the embedded database engine that stores data in a local file.
- Tauri SQL is the app-side access layer (plugin/API) used to run SQL from the desktop app.

Current usage in AIRIS:

- Desktop settings/runtime data: accessed via Tauri SQL, stored in SQLite files.
- Agent run lifecycle and replay durability: persisted by the backend service using a dedicated model layer in `api/data/runStore.ts` (Node sqlite/sqlite3 under the hood).

```mermaid
flowchart LR
  A[React UI] --> B[Tauri invoke bridge]
  B --> C[Tauri SQL plugin/API]
  C --> D[SQLite file on disk]

  E[Backend agent service] --> F[sqlite and sqlite3 Node libraries]
  F --> G[agent-runs.sqlite]
```

Notes:

- Tauri SQL is not a separate database engine.
- SQLite is the underlying database technology in both paths.
- Backend run state persistence is local to the machine by default.

### Backend Run Store Model

Run lifecycle persistence is now separated from route handlers into a backend data-model module:

- `api/data/runStore.ts` owns SQLite initialization, migrations, and run lifecycle CRUD/query logic.
- `api/agent.ts` consumes that module, keeping route code focused on request validation and response shaping.
- Deleting a remote chat session can also clean up linked run lifecycle rows when `runId` metadata is present in stored session messages.

### Knowledge Graph

Intelligent code indexing and caching with **enhanced relationship extraction**:

- Parses files into functions, classes, imports
- **Advanced relationship tracking**:
  - `calls` - Function calls another function
  - `extends` - Class extends parent class
  - `implements` - Class implements interface
  - `uses` - Uses variables or dependencies
  - `defines` - Class defines methods
  - `contains` / `belongsTo` - Component hierarchy
  - `imports` - Module dependencies
- **Pattern matching engine** - Detects code structures and patterns
- **Semantic analysis** - Understands code intent and complexity
- **Smart caching** - LRU eviction with recency+frequency scoring
- **Token estimation** - Automatic token counting

### Context Providers

- **ObservabilityProvider** - Collects telemetry and event logging
- **AgentProvider** - Manages agentic task execution
- **ThemeProvider** - UI theme management

## 🚀 Usage

AIRIS can be used at [airis.4onstudios.com](https://airis.4onstudios.com/)

### Desktop App 🖥️

AIRIS is available as a **native desktop application** for macOS, Windows, and Linux using [Tauri](https://tauri.app/).

**Benefits:**

- Native performance with system integration
- Direct file system access
- Offline support

**Quick Start:**

```bash
# Development
npm run tauri:dev

# Production build
npm run tauri:build
```

Installers will be in `src-tauri/target/release/bundle/`

Pushing a version tag matching `v*` builds the macOS, Windows, and Linux
`.deb`/`.rpm` installers and uploads them to the matching GitHub Release.
AppImage can be selected explicitly when manually running the release workflow
for an existing tag.

macOS release builds require the `APPLE_CERTIFICATE`,
`APPLE_CERTIFICATE_PASSWORD`, `KEYCHAIN_PASSWORD`, `APPLE_SIGNING_IDENTITY`,
`APPLE_API_ISSUER`, `APPLE_API_KEY`, and base64-encoded
`APPLE_API_PRIVATE_KEY` GitHub Actions secrets for Developer ID signing and
notarization.

If a desktop launch displays **AIRIS failed to start**, copy the complete error
message and source location shown in the diagnostic panel, and include the
installed app version. Errors after the UI mounts display a dismissible
**AIRIS encountered a runtime error** panel without replacing the workspace.
Signing and notarization verify distribution requirements, not frontend startup.
All diff-editor surfaces use `MonacoDiffEditor` to detach their model pair before
disposing it, including keyed remounts when diff content or view mode changes.

### Running Locally (Web)

To run locally, clone the repository and run the following:

```bash
$ make build
$ make run
```

### ACP Standalone Adapter

AIRIS also exposes its coding agent as a standalone ACP entrypoint over stdio.

- This is intentionally separate from the main AIRIS web and desktop server surface.
- Use it when you want to connect an ACP-compatible host or another agent integration to the Iris coding agent.
- This standalone entrypoint is separate from the chat UI's ACP client integration.

Run it with:

```bash
npm run agent:acp -- --model gpt-4o --workspace /absolute/workspace/path
```

Supported configuration:

- `--model` or `IRIS_ACP_MODEL_ID`
- `--workspace` or `IRIS_ACP_WORKSPACE`
Desktop-saved provider keys are hydrated automatically for ACP startup when available, so the standalone ACP adapter can be reused by external ACP clients without routing through the main AIRIS server.

#### Codex in the chat agent selector

Choose **Codex** from the ACP agent selector beside the composer to run
[@agentclientprotocol/codex-acp](https://github.com/agentclientprotocol/codex-acp)
in the active workspace. Install dependencies with `npm install`. Codex can use
the **OpenAI API key** saved under Settings → API Keys, or the optional
**Codex API Key** there (which takes precedence). A `CODEX_API_KEY` or
`OPENAI_API_KEY` in the server environment works too. When a key is available
and Codex needs authentication, Iris selects ACP API-key authentication; an
existing Codex login (`npx codex login`) also works without a key. The Codex
key stays in local settings rather than the Iris provider-key endpoint.
Removing a desktop-saved Codex key stops its use on subsequent agent launches;
keys explicitly supplied through the server environment remain available.
Codex receives only its own API keys and required runtime settings, not keys
for other model providers.
Codex uses its own model configuration; the Iris model picker is hidden
while Codex is selected, and selecting Iris restores the previous model.
Desktop bundles include the Codex ACP adapter and the platform-specific Codex
binary from the installed npm dependencies.

Approvals follow the composer setting: **Default Approvals** runs Codex in its
workspace-write preset, so edits inside the workspace apply directly (reviewed
through the usual Keep/Undo diffs), and command escalations pause for an
interactive confirmation card. Commandless requests to widen permissions
(including network access) are denied in Default Approvals; they cannot be
executed by the terminal confirmation card. File-change requests outside the
workspace are denied in both modes. **Bypass Approvals** keeps Codex's
auto-review preset and automatically approves other permission escalations.
Completed ACP edits reported outside the workspace are excluded from file
previews and Keep/Undo results even if no permission request was sent.
Deleted files are reviewable through Keep/Undo only when their complete prior
contents can be recovered; partial diff hunks alone cannot safely restore them.

#### Agent Permissions & File Access

- ACP is the runtime/session transport for the coding agent.
- File traversal is handled by workspace file tools (`readFile`, `searchFiles`, repo-map lookup, terminal `find` fallback).
- LSP is used for code intelligence (definition, references, symbols, completions), not filesystem traversal.

Permission boundary behavior:

- The agent is scoped to the active workspace root.
- Relative path traversal outside workspace (for example, `../`) is blocked.
- Absolute paths outside workspace are treated as hints and can be recovered only when a matching file exists inside the active workspace.
- If no safe in-workspace match is found, access is denied.
- Risky actions (for example, command execution requiring approval) stay confirmation-gated in ACP flows.

#### External Agent Manifest (Open Source Host + Private Runtime)

AIRIS now loads optional external agents through a manifest file only.
Legacy shim env flags were removed.

- Web/API path manifest: `IRIS_AGENT_EXTERNAL_AGENT_MANIFEST_PATH`
- ACP standalone path manifest: `IRIS_ACP_EXTERNAL_AGENT_MANIFEST_PATH`

If a manifest is missing or fails health checks, AIRIS falls back to the built-in Iris runtime.

Manifest fields:

- `id` (string, required)
- `name` (string, required)
- `version` (string, optional, default `0.1.0`)
- `description` (string, optional)
- `modulePath` (string, required)
- `exportName` (string, optional)
- `capabilities` (map of capability name -> boolean, optional)
- `permissions` (map of permission name -> `allow` | `deny` | `ask`, optional)

The runtime module can export one of:

- `createAgentRuntime`
- `createRuntime`
- `default`

This enables an open-source editor host while keeping the real agent implementation private.
For private deployment, point the manifest module to a local adapter that talks to your private CLI/service.

##### Runtime Factory Context Contract

The manifest runtime factory is called with:

- `modelId` (selected model for the session)
- `workspacePath` (active workspace root)
- `mcpServers` (sanitized MCP server configuration list)

Your external runtime should treat this context as the source of truth for session startup.

##### Preferred Agent Selection

AIRIS supports a preferred agent id for chat startup.

- The setting defaults to `iris`.
- If the preferred id is present and eligible, that runtime is used.
- If the preferred id is missing or not eligible, AIRIS falls back to the default Iris runtime.

##### Capability and Permission Policy Enforcement

Runtime selection applies policy checks before creating the preferred runtime.

- Required capabilities: `tool_calling`, `streaming`
- Required permissions: `workspace_read`

If a preferred external agent does not satisfy the required policy, AIRIS will not select it and will safely resolve to the default runtime.

### Keyboard Shortcuts

- `⌘B` / `Ctrl+B` - Toggle Sidebar
- `⌘J` / `Ctrl+J` - Toggle AI Assistant

## ️ Development

### Project Structure

```
src/
├── library/
│   ├── eventBus.ts             # Event emitter system
│   ├── knowledgeGraph.ts       # Token optimization via caching
│   ├── patternMatcher.ts       # Advanced code pattern detection
│   ├── observabilityHooks.ts   # React hooks for tracking
│   ├── agentApi.ts             # Agent runtime API client
│   ├── lsp/                    # Language server protocol integration
│   └── [20+ other utilities]   # File operations, theme, workspace, etc.
├── contexts/
│   ├── ObservabilityContext.tsx # Telemetry logging
│   ├── AgentContext.tsx         # Agent task management
│   └── ThemeContext.tsx         # Theme management
├── components/
│   ├── TerminalPanel.tsx        # Integrated terminal
│   ├── DiffEditor.tsx           # Diff view for code review
│   ├── Settings.tsx             # Configuration UI
│   └── [20+ other components]   # Chat, editor, UI components
└── containers/
    ├── ChatBot.tsx            # AI chat interface
    ├── CodeEditor.tsx         # Code editing container
    └── [other containers]     # Header, sidebar, etc.
```

Additional important paths:

- `api/` - server routes, agent runtime wiring, and backend services
- `api/data/runStore.ts` - backend run lifecycle model/repository for SQLite persistence
- `src-tauri/` - desktop shell, capabilities, build settings, and native resources
- `tests/` - integration and behavioral tests for agent, UI, and platform flows

### Key Technologies

- **React** - UI framework
- **CodeMirror** - Code editor
- **Event-driven architecture** - Decoupled components
- **Knowledge graphs** - Code relationship tracking with semantic analysis
- **Pattern matching** - Inspired by NLP techniques for code analysis
- **LRU caching** - Token optimization
- **Context API** - State management

### Integration Example

```javascript
import { useFileTracking } from "./library/observabilityHooks";
import { useSmartContext } from "./library/telemetryHooks";

// Track file operations
const { trackFileOpen, trackCodeChange } = useFileTracking();
trackFileOpen({ name: "App.tsx", path: "/src/index.tsx", content: "..." });

// Get optimized context for AI chat
const { queryContext } = useSmartContext();
const context = queryContext({
  activeFile: "/src/index.tsx",
  openFiles: ["/src/library/knowledgeGraph.ts"],
  maxTokens: 4000,
});
// Returns only relevant code, saving tokens!
```

### Semantic Analysis Example

```javascript
// The knowledge graph automatically extracts relationships:
const code = `
class UserService extends BaseService {
  async getUser(id) {
    return this.api.fetchUser(id);
  }
}
`;

// Extracted relationships:
// - UserService extends BaseService (inheritance)
// - getUser calls this.api.fetchUser (function call)
// - UserService uses this.api (dependency)
// - UserService defines getUser (method)

// Query relationships
const graph = knowledgeGraph.getNode("UserService");
console.log(graph.relationships);
// {
//   extends: ["BaseService"],
//   calls: ["fetchUser"],
//   uses: ["api"],
//   defines: ["getUser"]
// }
```

### Pattern Matching

The pattern matcher provides advanced code structure detection inspired by NLP techniques:

```javascript
import { createDefaultMatcher, CommonPatterns } from "./library/patternMatcher";

const matcher = createDefaultMatcher();
const code = `
function calculateTotal(items) {
  return items.reduce((sum, item) => sum + item.price, 0);
}
`;

// Find all patterns
const patterns = matcher.findPatterns(code);
console.log(patterns);
// [
//   { type: 'function_declaration', name: 'calculateTotal', ... },
//   { type: 'arrow_function', ... }
// ]

// Available CommonPatterns:
// - FUNCTION_DECLARATION
// - CLASS_DECLARATION
// - CLASS_INHERITANCE
// - METHOD_CALL
// - ARROW_FUNCTION
// - ASYNC_FUNCTION
// - IMPORT_STATEMENT
// - EXPORT_STATEMENT
// - REACT_COMPONENT
// - HOOK_USAGE
```

### Custom Event Tracking

```javascript
import { eventBus, Events } from "./library/eventBus";

// Emit custom events
eventBus.emit(Events.AGENT_START, {
  task: "Refactor component",
  type: "refactor",
});

// Subscribe to events
const unsubscribe = eventBus.subscribe(Events.CODE_CHANGE, (data) => {
  console.log("Code changed:", data);
});
```

##  Privacy & Security

- All data processed locally
- No external telemetry by default
- User controls all data
- Export functionality for debugging only

## 🤝 Contributing

Contributions are welcome and encouraged.

Whether you want to fix bugs, improve docs, or ship features, your help is appreciated.

Great places to contribute:

- Add new event types in `src/library/eventBus.ts`
- Improve graph extraction and context selection in `src/library/knowledgeGraph.ts`
- Build new dashboard visualizations
- Integrate additional metrics

How to contribute:

1. Fork the repo and create a feature branch from `main`
2. Make focused changes with tests when applicable
3. Run local checks and confirm the app still builds
4. Open a pull request with a clear summary and screenshots for UI changes

Documentation improvements are also first-class contributions. If you find outdated docs, open a PR to correct them.

### Developer Setup (Git Hooks)

This repository uses a local pre-commit hook to prevent committing generated test artifacts.

1. Install dependencies (this automatically runs the hook installer via `prepare`):

```bash
npm install
```

2. If needed, manually re-install hooks:

```bash
npm run prepare
```

3. Verify hooks are active:

```bash
git config --local --get core.hooksPath
```

Expected output:

```text
.githooks
```

## 📚 Learn More

### Documentation Index

- [Quick reference](QUICK_REFERENCE.md)
- [Agent capabilities](AGENT_CAPABILITIES.md)
- [LSP integration](LSP_INTEGRATION.md)
- [Safety middleware guide](SAFETY_MIDDLEWARE_GUIDE.md)
- [File operations guide](FILE_OPERATIONS_GUIDE.md)
- [Architecture diagram](ARCHITECTURE_DIAGRAM.md)
- [Icon system spec](ICON_SYSTEM_SPEC.md)

### Architecture Patterns Used

- **Event-Driven Architecture** - Pub/Sub for decoupled communication
- **Knowledge Graphs** - Relationship tracking and semantic understanding
- **LRU Caching** - Least Recently Used eviction strategy
- **Observer Pattern** - Multiple subscribers to events
- **Context API Pattern** - Global state management

### Inspired By

- React Native's Event Emitters
- Neo4j Knowledge Graphs
- Redis Caching Strategies
- OpenTelemetry Observability

## 📄 License

ISC

## 🙏 Acknowledgements

Built by Uka Osim. Thanks to:

- The open-source community for inspiration and tools
