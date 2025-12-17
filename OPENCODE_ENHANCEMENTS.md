# OpenCode-Inspired Agent Enhancements

This document describes the enhancements made to our agent system based on OpenCode's architecture.

## Overview

We've implemented key features from OpenCode to improve our coding agent:

1. **Multi-Agent System** with different modes and capabilities
2. **Permission System** for safe tool execution
3. **Session Management** for better context tracking
4. **Knowledge Graph Integration** for intelligent code parsing

## New Features

### 1. Agent Configuration System (`src/agent/config/agentConfig.js`)

**Built-in Agents:**

#### Primary Agents (user-selectable):

- **build** - Full-featured development agent with all tools enabled

  - Permission: Full access to edit, write, delete, terminal
  - Color: Green (#4CAF50)
  - Max Steps: 25

- **plan** - Read-only agent for analysis and planning
  - Permission: Read-only, denies all file modifications
  - Only allows safe terminal commands (ls, cat, grep, git status, etc.)
  - Color: Blue (#2196F3)
  - Max Steps: 20
  - Use case: Analyze code, create plans, review without changes

#### Subagents (invoked by primary agents):

- **research** - Deep codebase exploration and search

  - Specialized in finding patterns and code relationships
  - Uses knowledge graph extensively
  - Color: Orange (#FF9800)
  - Max Steps: 15

- **review** - Code review focusing on quality
  - Checks for security, performance, best practices
  - Provides actionable feedback
  - Color: Purple (#9C27B0)
  - Max Steps: 15

**Agent Configuration Schema:**

```javascript
{
  name: string,
  description: string?,
  mode: "primary" | "subagent" | "all",
  model: { providerID, modelID }?,
  temperature: number?,
  topP: number?,
  maxSteps: number,
  tools: { [toolName]: boolean },
  permission: {
    edit: "allow" | "deny" | "ask",
    terminal: { [pattern]: "allow" | "deny" | "ask" },
    fileRead: "allow" | "deny" | "ask",
    fileWrite: "allow" | "deny" | "ask",
    fileDelete: "allow" | "deny" | "ask",
  },
  prompt: string?,
  color: string?,
  options: object
}
```

**Agent Registry API:**

- `agentRegistry.register(config)` - Register new agent
- `agentRegistry.get(name)` - Get agent by name
- `agentRegistry.list(options)` - List all agents
- `agentRegistry.getPrimaryAgents()` - Get selectable agents
- `agentRegistry.getSubagents()` - Get invocable agents
- `agentRegistry.isToolEnabled(agent, tool)` - Check tool availability
- `agentRegistry.checkPermission(agent, action, context)` - Check permissions

### 2. Permission System (`src/agent/config/permissionChecker.js`)

**Three Permission Levels:**

- **allow** - Execute without asking
- **deny** - Block execution
- **ask** - Require user confirmation (future: prompt user)

**Permission Checks for:**

- File operations (read, write, edit, delete)
- Terminal commands (pattern-based matching)
- Tool execution

**Example Terminal Permission Patterns:**

```javascript
terminal: {
  "ls*": "allow",        // Allow all ls commands
  "git status*": "allow", // Allow git status
  "rm*": "ask",          // Ask before delete
  "*": "deny"            // Deny everything else
}
```

**API:**

- `PermissionChecker.checkToolExecution(agent, tool, params)`
- `PermissionChecker.wrapToolWithPermission(tool, execute, agent)`
- `createPermissionAwareTool(tool, agent)`

### 3. Session Management (`src/agent/config/sessionManager.js`)

**SessionContext** tracks:

- Conversation messages and history
- Tool calls and their results
- File access patterns (reads/writes per file)
- Command execution history
- Working files vs relevant files
- Active task state
- Session metrics (messages, tool calls, tokens used)

**SessionManager** provides:

- Create and manage multiple sessions
- Track active session
- List all sessions
- Clean up old sessions
- Export session data

**Usage:**

```javascript
import { sessionManager } from "./sessionManager";

// Create session
const session = sessionManager.createSession({
  agentName: "build",
  model: "gpt-4",
});

// Add message
session.addMessage({ role: "user", content: "Hello" });

// Record tool call
session.recordToolCall("readFile", { filePath: "app.js" }, result);

// Get context for AI
const context = session.getAIContext({ maxMessages: 10 });

// Get summary
const summary = session.getSummary();
```

### 4. Knowledge Graph Integration

**Enhanced ReadFile Tool:**

- Automatically parses code files using knowledge graph
- Returns component breakdown (functions, classes, imports)
- Provides token count and relationships
- Language detection and parsing

**New QueryKnowledgeGraph Tool:**

- Query types: summary, relationships, components, related-files, stats
- Get deep insights from parsed files
- Find dependencies and connections
- Analyze code structure

**Usage in Agent Instructions:**

- Read files to automatically index them
- Query knowledge graph for insights without re-reading
- Find related files through import/dependency tracking

## Integration with Existing Agent

The new features integrate with your existing agent in `src/agent/index.js`:

1. **Knowledge Graph** - Already integrated
   - `readFile` tool automatically parses files
   - `queryKnowledgeGraph` tool provides insights
2. **Session Management** - Ready to integrate

   - Track conversation context
   - Monitor file access patterns
   - Export session data for analysis

3. **Agent System** - Ready to switch

   - Define which agent to use: 'build', 'plan', 'research', 'review'
   - Apply permission checks to tools
   - Configure agent-specific behaviors

4. **Permission System** - Ready to apply
   - Wrap tools with permission checks
   - Enforce agent restrictions
   - Log permission requests

## Next Steps

### To fully activate these features:

1. **Update Agent Factory** (`src/agent/index.js`):

   ```javascript
   import { agentRegistry } from "./config/agentConfig.js";
   import { sessionManager } from "./config/sessionManager.js";
   import { createPermissionAwareTool } from "./config/permissionChecker.js";

   export const createCodingAgent = (modelId, workspacePath, options = {}) => {
     const agentName = options.agentName || "build";
     const agent = agentRegistry.get(agentName);

     // Create session
     const session = sessionManager.createSession({
       agentName,
       model: modelId,
     });

     // Wrap tools with permissions
     const tools = {};
     for (const [name, tool] of Object.entries(originalTools)) {
       if (agentRegistry.isToolEnabled(agentName, name)) {
         tools[name] = createPermissionAwareTool(tool, agentName);
       }
     }

     return new Agent({
       ...agent,
       tools,
       instructions: agent.prompt || defaultInstructions,
     });
   };
   ```

2. **Add Agent Selector UI**:

   - Allow users to switch between agents (build/plan)
   - Show agent capabilities and restrictions
   - Display permission requests

3. **Session Dashboard**:

   - Show active session info
   - Display file access patterns
   - Show tool call history
   - Export session data

4. **Permission Prompts**:
   - When permission level is "ask", show UI prompt
   - Allow/deny specific actions
   - Remember permission choices

## Benefits

1. **Safety**: Plan agent can't accidentally modify files
2. **Specialization**: Different agents for different tasks
3. **Transparency**: Track what the agent is doing
4. **Control**: Fine-grained permission system
5. **Intelligence**: Knowledge graph provides better context
6. **Auditability**: Session tracking shows full history

## Example Workflows

### Code Review Workflow:

1. Switch to 'plan' agent
2. Agent analyzes code (read-only)
3. Provides suggestions
4. Switch to 'build' agent to implement

### Research Workflow:

1. Invoke 'research' subagent
2. Deep exploration of codebase
3. Returns findings to primary agent
4. Primary agent uses info to implement

### Safe Exploration:

1. Use 'plan' agent on unfamiliar codebase
2. Explore without risk of changes
3. Terminal commands require permission
4. Review suggestions before implementing
