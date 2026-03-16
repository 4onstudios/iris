/**
 * Agent Configuration System
 * Inspired by OpenCode's agent architecture
 * Supports multiple agents with different capabilities and permissions
 */

import { z } from "zod";

/**
 * Permission levels for tool execution
 */
export const PermissionLevel = z.enum(["allow", "deny", "ask"]);

/**
 * Agent mode types
 */
export const AgentMode = z.enum(["primary", "subagent", "all"]);

/**
 * Agent configuration schema
 */
export const AgentConfigSchema = z.object({
  name: z.string(),
  description: z.string().optional(),
  mode: AgentMode,
  native: z.boolean().default(false),
  hidden: z.boolean().default(false),

  // Model configuration
  model: z
    .object({
      providerID: z.string(),
      modelID: z.string(),
    })
    .optional(),

  // Behavior settings
  temperature: z.number().min(0).max(2).optional(),
  topP: z.number().min(0).max(1).optional(),
  maxSteps: z.number().int().positive().default(25),

  // Tool permissions
  tools: z.record(z.boolean()).default({}),

  // Permission system
  permission: z
    .object({
      edit: PermissionLevel.default("allow"),
      terminal: z.record(z.string(), PermissionLevel).default({ "*": "allow" }),
      fileRead: PermissionLevel.default("allow"),
      fileWrite: PermissionLevel.default("allow"),
      fileDelete: PermissionLevel.default("ask"),
    })
    .default({}),

  // Custom prompt
  prompt: z.string().optional(),

  // UI settings
  color: z.string().optional(),

  // Additional options
  options: z.record(z.string(), z.unknown()).default({}),
});

export type PermissionLevelType = z.infer<typeof PermissionLevel>;
export type AgentModeType = z.infer<typeof AgentMode>;
export type AgentConfig = z.infer<typeof AgentConfigSchema>;
type AgentConfigOverride = Partial<AgentConfig> & {
  tools?: Partial<AgentConfig["tools"]>;
  permission?: Partial<AgentConfig["permission"]> & {
    terminal?: Partial<AgentConfig["permission"]["terminal"]>;
  };
};

/**
 * Built-in agent configurations
 */
export const BUILTIN_AGENTS = {
  // Primary agent for full development work
  build: {
    name: "build",
    mode: "primary",
    native: true,
    description: "Full-featured development agent with all tools enabled",
    tools: {
      readFile: true,
      writeFile: true,
      editFile: true,
      deleteFile: true,
      searchFiles: true,
      grepSearch: true,
      listDirectory: true,
      runTerminalCommand: true,
      getSymbols: true,
      queryKnowledgeGraph: true,
    },
    permission: {
      edit: "allow",
      terminal: { "*": "allow" },
      fileRead: "allow",
      fileWrite: "allow",
      fileDelete: "ask",
    },
    maxSteps: 25,
    color: "#4CAF50",
  },

  // Planning agent with restricted permissions
  plan: {
    name: "plan",
    mode: "primary",
    native: true,
    description: "Read-only agent for code analysis and planning",
    tools: {
      readFile: true,
      writeFile: false,
      editFile: false,
      deleteFile: false,
      searchFiles: true,
      grepSearch: true,
      listDirectory: true,
      runTerminalCommand: false,
      getSymbols: true,
      queryKnowledgeGraph: true,
    },
    permission: {
      edit: "deny",
      terminal: {
        // Allow safe read-only commands
        "ls*": "allow",
        "cat*": "allow",
        "grep*": "allow",
        "find*": "allow",
        "git status*": "allow",
        "git log*": "allow",
        "git diff*": "allow",
        "*": "deny",
      },
      fileRead: "allow",
      fileWrite: "deny",
      fileDelete: "deny",
    },
    maxSteps: 20,
    color: "#2196F3",
    prompt: `You are a planning and analysis agent. Your role is to:
- Analyze code and suggest improvements
- Create detailed implementation plans
- Review code for issues and best practices
- Answer questions about the codebase

You CANNOT modify files or execute commands. Focus on analysis and recommendations.`,
  },

  // Research subagent for complex searches
  research: {
    name: "research",
    mode: "subagent",
    native: true,
    description: "Specialized agent for deep codebase exploration and research",
    tools: {
      readFile: true,
      writeFile: false,
      editFile: false,
      deleteFile: false,
      searchFiles: true,
      grepSearch: true,
      listDirectory: true,
      runTerminalCommand: false,
      getSymbols: true,
      queryKnowledgeGraph: true,
      regexSearch: true,
    },
    permission: {
      edit: "deny",
      terminal: { "*": "deny" },
      fileRead: "allow",
      fileWrite: "deny",
      fileDelete: "deny",
    },
    maxSteps: 15,
    color: "#FF9800",
    prompt: `You are a research agent specialized in exploring codebases.
Your role is to:
- Find files and code patterns across the project
- Analyze code relationships and dependencies
- Answer questions about code structure
- Use the knowledge graph to understand code connections

Use multiple search strategies to find relevant information. Be thorough but efficient.`,
  },

  // Review subagent for code review
  review: {
    name: "review",
    mode: "subagent",
    native: true,
    description: "Code review agent focusing on quality and best practices",
    tools: {
      readFile: true,
      writeFile: false,
      editFile: false,
      deleteFile: false,
      searchFiles: true,
      grepSearch: true,
      getSymbols: true,
      queryKnowledgeGraph: true,
    },
    permission: {
      edit: "deny",
      terminal: { "*": "deny" },
      fileRead: "allow",
      fileWrite: "deny",
      fileDelete: "deny",
    },
    maxSteps: 15,
    color: "#9C27B0",
    prompt: `You are a code review agent. Focus on:
- Security vulnerabilities
- Performance issues
- Code quality and maintainability
- Best practices and patterns
- Potential bugs

Provide specific, actionable feedback with examples.`,
  },
} satisfies Record<string, z.input<typeof AgentConfigSchema>>;

/**
 * Agent registry for managing agent configurations
 */
export class AgentRegistry {
  agents: Map<string, AgentConfig>;

  constructor() {
    this.agents = new Map();
    this.loadBuiltinAgents();
  }

  /**
   * Load built-in agent configurations
   */
  loadBuiltinAgents() {
    for (const [key, config] of Object.entries(BUILTIN_AGENTS)) {
      this.register(config);
    }
  }

  /**
   * Register a new agent
   */
  register(config: z.input<typeof AgentConfigSchema>) {
    const validated = AgentConfigSchema.parse(config);
    this.agents.set(validated.name, validated);
    return validated;
  }

  /**
   * Get an agent by name
   */
  get(name: string) {
    return this.agents.get(name);
  }

  /**
   * List all agents
   */
  list(options: { mode?: AgentModeType; hideNative?: boolean } = {}) {
    const { mode, hideNative } = options;
    let agents = Array.from(this.agents.values());

    if (mode) {
      agents = agents.filter((a) => a.mode === mode || a.mode === "all");
    }

    if (hideNative) {
      agents = agents.filter((a) => !a.native);
    }

    return agents;
  }

  /**
   * Get primary agents (can be selected as main agent)
   */
  getPrimaryAgents() {
    return this.list({ mode: "primary" }).filter((a) => !a.hidden);
  }

  /**
   * Get subagents (can be invoked by primary agents)
   */
  getSubagents() {
    return this.list({ mode: "subagent" }).filter((a) => !a.hidden);
  }

  /**
   * Check if a tool is enabled for an agent
   */
  isToolEnabled(agentName: string, toolName: string) {
    const agent = this.get(agentName);
    if (!agent) return false;

    // Check explicit tool configuration
    if (toolName in agent.tools) {
      return agent.tools[toolName];
    }

    // Default to true if not specified
    return true;
  }

  /**
   * Check permission level for an action
   */
  checkPermission(
    agentName: string,
    action: "edit" | "fileRead" | "fileWrite" | "fileDelete" | "terminal",
    context: { command?: string } = {}
  ): PermissionLevelType {
    const agent = this.get(agentName);
    if (!agent) return "deny";

    const { permission } = agent;

    switch (action) {
      case "edit":
        return permission.edit;

      case "fileRead":
        return permission.fileRead;

      case "fileWrite":
        return permission.fileWrite;

      case "fileDelete":
        return permission.fileDelete;

      case "terminal": {
        const { command } = context;
        if (!command) return "deny";

        // Check specific command patterns
        for (const [pattern, level] of Object.entries(permission.terminal)) {
          if (pattern === "*") continue;

          // Simple glob matching
          const regex = new RegExp("^" + pattern.replace(/\*/g, ".*") + "$");
          if (regex.test(command)) {
            return level;
          }
        }

        // Fall back to wildcard
        return permission.terminal["*"] || "deny";
      }

      default:
        return "deny";
    }
  }

  /**
   * Merge agent configuration with overrides
   */
  mergeConfig(baseName: string, overrides: AgentConfigOverride) {
    const base = this.get(baseName);
    if (!base) return null;

    return AgentConfigSchema.parse({
      ...base,
      ...overrides,
      tools: { ...base.tools, ...overrides.tools },
      permission: {
        ...base.permission,
        ...overrides.permission,
        terminal: {
          ...base.permission.terminal,
          ...overrides.permission?.terminal,
        },
      },
    });
  }
}

// Singleton instance
export const agentRegistry = new AgentRegistry();

export default AgentRegistry;
