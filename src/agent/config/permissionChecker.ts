/**
 * Permission Checker for Agent Tools
 * Inspired by OpenCode's permission system
 * Validates tool execution against agent permissions
 */

import { agentRegistry } from "./agentConfig";
import type { AgentConfig, PermissionLevelType } from "./agentConfig";

type ToolParams = Record<string, unknown>;

type ToolResult = Record<string, unknown> & {
  success?: boolean;
  error?: string;
};

// eslint-disable-next-line no-unused-vars
type ToolExecute = (params: ToolParams) => Promise<ToolResult>;

type PermissionAwareTool = {
  name?: string;
  execute: ToolExecute;
  [key: string]: unknown;
};

/**
 * Permission check result
 */
export class PermissionCheckResult {
  allowed: boolean;
  level: PermissionLevelType;
  reason: string | null;

  constructor(
    allowed: boolean,
    level: PermissionLevelType,
    reason: string | null = null
  ) {
    this.allowed = allowed;
    this.level = level; // 'allow', 'deny', 'ask'
    this.reason = reason;
  }

  static allow(reason: string | null = null) {
    return new PermissionCheckResult(true, "allow", reason);
  }

  static deny(reason: string) {
    return new PermissionCheckResult(false, "deny", reason);
  }

  static ask(reason: string) {
    return new PermissionCheckResult(false, "ask", reason);
  }
}

/**
 * Permission checker for agent actions
 */
export class PermissionChecker {
  /**
   * Check if agent can execute a tool
   */
  static checkToolExecution(
    agentName: string,
    toolName: string,
    params: ToolParams = {}
  ) {
    const agent = agentRegistry.get(agentName);

    if (!agent) {
      return PermissionCheckResult.deny(`Agent '${agentName}' not found`);
    }

    // Check if tool is enabled for this agent
    if (!agentRegistry.isToolEnabled(agentName, toolName)) {
      return PermissionCheckResult.deny(
        `Tool '${toolName}' is disabled for agent '${agentName}'`
      );
    }

    // Check specific tool permissions
    return this.checkToolPermission(agent, toolName, params);
  }

  /**
   * Check permission for specific tool
   */
  static checkToolPermission(
    agent: AgentConfig,
    toolName: string,
    params: ToolParams
  ) {
    switch (toolName) {
      case "writeFile":
      case "createDirectory":
        return this.checkFileWritePermission(agent, params);

      case "editFile":
        return this.checkFileEditPermission(agent, params);

      case "deleteFile":
        return this.checkFileDeletePermission(agent, params);

      case "runTerminalCommand":
        return this.checkTerminalPermission(agent, params);

      case "readFile":
      case "listDirectory":
      case "getSymbols":
        return this.checkFileReadPermission(agent, params);

      default:
        // Default to allow for search and analysis tools
        return PermissionCheckResult.allow();
    }
  }

  /**
   * Check file write permission
   */
  static checkFileWritePermission(agent: AgentConfig, params: ToolParams) {
    const level = agent.permission.fileWrite;

    switch (level) {
      case "allow":
        return PermissionCheckResult.allow();

      case "deny":
        return PermissionCheckResult.deny(
          `Agent '${agent.name}' is not permitted to write files`
        );

      case "ask":
        return PermissionCheckResult.ask(
          `Agent '${agent.name}' wants to write to: ${
            typeof params.filePath === "string" ? params.filePath : "file"
          }`
        );
    }
  }

  /**
   * Check file edit permission
   */
  static checkFileEditPermission(agent: AgentConfig, params: ToolParams) {
    const level = agent.permission.edit;

    switch (level) {
      case "allow":
        return PermissionCheckResult.allow();

      case "deny":
        return PermissionCheckResult.deny(
          `Agent '${agent.name}' is not permitted to edit files`
        );

      case "ask":
        return PermissionCheckResult.ask(
          `Agent '${agent.name}' wants to edit: ${typeof params.filePath === "string" ? params.filePath : "file"}`
        );
    }
  }

  /**
   * Check file delete permission
   */
  static checkFileDeletePermission(agent: AgentConfig, params: ToolParams) {
    const level = agent.permission.fileDelete;

    switch (level) {
      case "allow":
        return PermissionCheckResult.allow();

      case "deny":
        return PermissionCheckResult.deny(
          `Agent '${agent.name}' is not permitted to delete files`
        );

      case "ask":
        return PermissionCheckResult.ask(
          `Agent '${agent.name}' wants to delete: ${typeof params.filePath === "string" ? params.filePath : "file"}`
        );
    }
  }

  /**
   * Check terminal command permission
   */
  static checkTerminalPermission(agent: AgentConfig, params: ToolParams) {
    const command = typeof params.command === "string" ? params.command : null;

    if (!command) {
      return PermissionCheckResult.deny("No command specified");
    }

    const level = agentRegistry.checkPermission(agent.name, "terminal", {
      command,
    });

    switch (level) {
      case "allow":
        return PermissionCheckResult.allow();

      case "deny":
        return PermissionCheckResult.deny(
          `Agent '${agent.name}' is not permitted to run command: ${command}`
        );

      case "ask":
        return PermissionCheckResult.ask(
          `Agent '${agent.name}' wants to run: ${command}`
        );
    }
  }

  /**
   * Check file read permission
   */
  static checkFileReadPermission(agent: AgentConfig, params: ToolParams) {
    const level = agent.permission.fileRead;

    switch (level) {
      case "allow":
        return PermissionCheckResult.allow();

      case "deny":
        return PermissionCheckResult.deny(
          `Agent '${agent.name}' is not permitted to read files`
        );

      case "ask":
        return PermissionCheckResult.ask(
          `Agent '${agent.name}' wants to read: ${typeof params.filePath === "string" ? params.filePath : "file"}`
        );
    }
  }

  /**
   * Wrap tool execution with permission check
   */
  static wrapToolWithPermission(
    toolName: string,
    originalExecute: ToolExecute,
    agentName: string
  ) {
    return async (params: ToolParams): Promise<ToolResult> => {
      // Check permission
      const permissionCheck = this.checkToolExecution(
        agentName,
        toolName,
        params
      );

      if (!permissionCheck.allowed) {
        if (permissionCheck.level === "ask") {
          // In a real implementation, this would prompt the user
          // For now, we'll log and deny
          console.warn(`Permission required: ${permissionCheck.reason}`);
          return {
            success: false,
            error: `Permission denied: ${permissionCheck.reason}`,
            requiresPermission: true,
            permissionReason: permissionCheck.reason,
          };
        }

        return {
          success: false,
          error: permissionCheck.reason,
          permissionDenied: true,
        };
      }

      // Permission granted, execute tool
      try {
        const result = await originalExecute(params);
        return result;
      } catch (error) {
        const err = error as Error;
        return {
          success: false,
          error: err.message,
        };
      }
    };
  }
}

/**
 * Create permission-aware tool wrapper
 */
export function createPermissionAwareTool(
  tool: PermissionAwareTool,
  agentName: string
) {
  return {
    ...tool,
    execute: PermissionChecker.wrapToolWithPermission(
      tool.name || "unknown",
      tool.execute,
      agentName
    ),
  };
}

export default PermissionChecker;
