import { z } from "zod";
import { executeCommand } from "./executeCommand";

type RunTerminalCommandParams = {
  command: string;
  cwd?: string;
  workspaceRoot?: string;
  timeout?: number;
  env?: NodeJS.ProcessEnv;
  runInBackground?: boolean;
  description?: string;
  skipConfirmation?: boolean;
};

type CommandResult = Record<string, unknown> & {
  success?: boolean;
  error?: string;
};

/**
 * Tool for running terminal commands
 *
 * IMPORTANT: All commands require user confirmation before execution.
 * This function delegates to executeCommand, which returns a pending_confirmation
 * status that triggers a user approval dialog in the UI. The command only executes
 * after the user explicitly approves it.
 *
 * @param {Object} params - The parameters for running a command
 * @param {string} params.command - The command to execute
 * @param {string} [params.cwd] - Current working directory for the command
 * @param {number} [params.timeout=30000] - Timeout in milliseconds
 * @param {Object} [params.env] - Environment variables
 * @param {boolean} [params.skipConfirmation=false] - Skip user confirmation (used internally after user approves)
 * @returns {Promise<Object>} Object containing success status and command output or error
 */
export async function runTerminalCommand({
  command,
  cwd = process.cwd(),
  workspaceRoot,
  timeout = 30000,
  env = {},
  runInBackground = false,
  description,
  skipConfirmation = false,
}: RunTerminalCommandParams): Promise<CommandResult> {
  // Route through executeCommand for consistent confirmation flow
  return executeCommand({
    command,
    cwd,
    workspaceRoot,
    timeout,
    env,
    runInBackground,
    description,
    skipConfirmation,
  });
}

/**
 * Tool metadata for agent system
 */
export const runTerminalCommandTool = {
  description:
    "Execute a terminal command and return its output. Requires user confirmation before execution.",
  parameters: z.object({
    command: z.string().describe("The command to execute"),
    cwd: z
      .string()
      .default(process.cwd())
      .describe("Current working directory for the command"),
    workspaceRoot: z
      .string()
      .optional()
      .describe(
        "Workspace root path for security validation - defaults to inferred repo root",
      ),
    timeout: z.number().default(30000).describe("Timeout in milliseconds"),
    env: z.record(z.string()).optional().describe("Environment variables"),
    runInBackground: z
      .boolean()
      .default(false)
      .describe("Run command as managed background task"),
    description: z
      .string()
      .optional()
      .describe("Optional short task description for background execution"),
    skipConfirmation: z
      .boolean()
      .default(false)
      .describe(
        "Skip user confirmation - only used internally after user approves the command",
      ),
  }),
  execute: runTerminalCommand,
};

export default runTerminalCommandTool;
