# 🚀 Agent Capabilities - Terminal & System Integration

## What Your Agent Can Now Do

Your agent has been enhanced with **full terminal and system command execution** capabilities. It can now seamlessly interact with your development environment, similar to how OpenCode operates.

## ACP Integration Mode

AIRIS also ships an ACP adapter as a **standalone stdio agent entrypoint**.

- Start it with `npm run agent:acp`.
- It is meant for ACP-compatible hosts and external agent integrations.
- It is intentionally separate from the main AIRIS HTTP server and UI routes.
- This keeps ACP reusable when a user wants to connect another agent host without coupling that flow to the AIRIS app server.

## Summary of New Features

### Interactive User Questions via Native Suspension ✅ NEW

```
Agent can now pause execution and explicitly ask the user for input
Example: "Which file should I edit first?" or "Approve this plan?"
```

- Supports agent-agnostic `ask_user` and `submit_plan` style pauses.
- Suspended tool prompts are surfaced in chat and wait for your reply.
- The agent no longer attempts to execute these prompts as normal tools.
- Works in both standard and streaming chat responses.

### Terminal Commands ✅

```
Agent can run: npm, git, make, build scripts, tests, custom commands
Example: "Run the tests for me"
```

### Open Files in Code Editor ✅

```
Agent can open: Any file in VS Code (auto-detects installed editor)
Example: "Open src/index.tsx in my editor"
```

### Open Files/Directories ✅

```
Agent can show: Generated files, folders, and project directories
Example: "Show me the build output"
```

### Browse URLs ✅

```
Agent can open: Any website or localhost address in default browser
Example: "Show me the app running at localhost:3000"
```

### Run Background Applications ✅

```
Agent can start: Long-running servers without blocking
Example: "Start the development server in the background"
```

## How to Use

### Request Pattern 1: "Open [file] in my editor"

```
You: "Open src/index.tsx in my editor"
Agent: Opens file in VS Code immediately
```

### Request Pattern 2: "Run [command]"

```
You: "Run the tests"
Agent: Executes npm test, shows results
```

### Request Pattern 3: "Start [application]"

```
You: "Start the dev server"
Agent: Runs npm run dev in background, reports ready
```

### Request Pattern 4: "Show me [file/directory]"

```
You: "Show me the dist folder"
Agent: Opens dist/ in file explorer
```

### Request Pattern 5: "Open [URL] in browser"

```
You: "Open localhost:3000"
Agent: Opens browser to your running app
```

### Request Pattern 6: Complex Workflows

```
You: "Set up the project, start dev server, and show me the code"
Agent:
  1. Runs npm install
  2. Starts npm run dev (background)
  3. Opens src/ in editor
  4. Reports: "Ready to develop!"
```

## Real-World Examples

### Example 1: Code Review

```
You: "Review the new component at src/components/ModelSelector.tsx"

Agent:
1. Opens ModelSelector.tsx in editor (you see the code)
2. Reads and analyzes the file
3. Provides detailed code review with specific line references
4. Suggests improvements
```

### Example 2: Full Development Setup

```
You: "Get me ready for development"

Agent:
1. Runs: npm install
2. Runs: npm run build
3. Opens: src/ folder
4. Runs: npm run dev (background)
5. Opens: localhost:3000 in browser
6. Reports: "Development environment ready!"
```

### Example 3: Debugging

```
You: "Debug why the tests are failing"

Agent:
1. Runs: npm test
2. Shows: Failed test names and line numbers
3. Opens: Failed test file in editor
4. Analyzes: The error and cause
5. Suggests: Fixes based on code analysis
```

### Example 4: Build & Deploy

```
You: "Build the project and show me the output"

Agent:
1. Runs: npm run build
2. Opens: dist/ folder to show files
3. Reports: Bundle size, file count, optimizations
4. Can deploy to cloud if configured
```

### Example 5: Performance Testing

```
You: "Test the performance of the app"

Agent:
1. Builds: Optimized version
2. Starts: Server on special test port
3. Opens: Lighthouse or performance tools
4. Reports: Performance metrics
5. Suggests: Optimizations
```

## Technical Details

### Available Actions

| Action    | Purpose                      | Example                  |
| --------- | ---------------------------- | ------------------------ |
| `edit`    | Open file in code editor     | Open file for editing    |
| `open`    | Show file/folder in explorer | Show generated output    |
| `browse`  | Open URL in browser          | Test the app             |
| `run`     | Execute script/application   | Start server             |
| `command` | Run shell commands           | npm, git, build commands |

### Tool Availability

The tool is automatically available in the agent and can be used for:

- ✅ Development workflows
- ✅ Testing and debugging
- ✅ Building and deployment
- ✅ Project setup and initialization
- ✅ Code review and analysis
- ✅ Performance testing
- ✅ Documentation generation

### Agent Personality

The agent now understands it has these capabilities and will:

- 🧠 **Think systematically** about how to best use tools
- 🔍 **Combine actions** for complex workflows
- 📊 **Show results** by opening files/folders for you
- 🚀 **Work efficiently** by running tasks in background
- 📝 **Provide status updates** at each step

## Security & Safety

### What's Protected

✅ Dangerous commands are blocked (rm -rf /, etc.)
✅ File paths are validated
✅ Environment is isolated
✅ User permissions are respected

### What's Allowed

✅ NPM operations
✅ Build scripts
✅ Test commands
✅ Development servers
✅ File viewing/editing
✅ Opening applications

## Platform Support

| OS      | Status       | Implementation          |
| ------- | ------------ | ----------------------- |
| macOS   | ✅ Tested    | Uses `open` command     |
| Windows | ✅ Supported | Uses `start` command    |
| Linux   | ✅ Supported | Uses `xdg-open` command |

## Editor Support

The agent automatically detects and uses:

1. **VS Code** (code or code-insiders)
2. **Nano** (lightweight editor)
3. **Vim** (advanced editor)

If none are installed, it will attempt to install VS Code or fall back to system default.

## Example Conversations

### Conversation 1: "Help me set up a new component"

```
You: Set up a new Button component for me

Agent:
- Creates: src/components/Button.tsx with template
- Creates: src/components/__tests__/Button.test.tsx
- Opens: Button.tsx in editor
- Runs: npm test (shows tests pass)
- Reports: "Component created and tested"
- You can now edit directly in editor
```

### Conversation 2: "Debug this API error"

```
You: The API is returning 500 errors. Debug it for me.

Agent:
- Searches: for API endpoint code
- Opens: server.ts in editor
- Runs: npm run server:debug
- Analyzes: error logs
- Suggests: Root cause and fixes
- You can edit the file while looking at it
```

### Conversation 3: "Prepare for deployment"

```
You: Get the project ready for production

Agent:
- Runs: npm install --production
- Runs: npm run build:prod
- Opens: dist/ folder
- Analyzes: Bundle size and dependencies
- Suggests: Optimizations
- Reports: "Ready to deploy"
```

## Next Steps

Now that your agent has these capabilities:

1. **Make requests naturally** - Ask for files to be opened, commands to be run
2. **Combine operations** - Request multi-step workflows
3. **Let agent show you work** - It will open files and applications for you
4. **Leverage the GUI** - No need to copy-paste code back and forth

## Troubleshooting

| Issue                | Solution                            |
| -------------------- | ----------------------------------- |
| Editor not opening   | Install VS Code or configure PATH   |
| Commands not working | Check Node.js and npm are installed |
| Browser not opening  | Check default browser is set        |
| File not found       | Verify path is correct              |

## Future Enhancements

Potential upcoming features:

- 🔄 Process monitoring and management
- 📱 Mobile app integration
- 🔐 Advanced permission system
- 🌐 Cloud deployment integration
- 📊 Detailed analytics and reporting

## Summary

Your agent is now a **full development environment controller** that can:

✅ Execute any command
✅ Open files and folders
✅ Show your work
✅ Manage applications
✅ Automate workflows

**Use it by requesting what you want to do, and the agent will handle the execution and display the results!**

---

For detailed documentation, see:

- [QUICK_REFERENCE.md](./QUICK_REFERENCE.md) - File operations quick reference
- [FILE_OPERATIONS_GUIDE.md](./FILE_OPERATIONS_GUIDE.md) - File operations implementation details
- [LSP_INTEGRATION.md](./LSP_INTEGRATION.md) - Language server integration

## Contributing to This Document

Help keep this capabilities guide accurate as tools evolve.

- Update examples when command flows or tool behavior changes
- Prefer concise, user-facing descriptions over implementation detail
- Submit docs improvements via pull request with a brief change summary
