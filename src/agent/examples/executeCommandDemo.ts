#!/usr/bin/env node

/**
 * Example: Agent Terminal & System Integration
 *
 * This demonstrates how the agent can execute commands on the terminal,
 * open applications like VS Code, and interact with the system.
 *
 * Similar to OpenCode's capabilities!
 */

import { createCodingAgent } from "../index";

function logAgentResponse(response: unknown): void {
  if (typeof response === "string") {
    console.log(response);
    return;
  }

  console.log(JSON.stringify(response, null, 2));
}

async function demonstrateExecuteCommand() {
  const agent = await createCodingAgent("gpt-4o", process.cwd());

  console.log("🚀 Agent Terminal & System Integration Demo\n");

  // Example 1: Let the agent decide what to do
  console.log("Example 1: Agent executes commands autonomously\n");

  const response = await agent.generate(
    `Here's what I need:
1. Open VS Code in the current project directory
2. Start the development server in the background
3. Open the app in a browser at localhost:3000
4. Show me what you did

Note: You have the executeCommand tool which supports:
- action: "edit" - open files in code editor
- action: "open" - open files/directories
- action: "run" - execute scripts (use detached: true for long-running)
- action: "browse" - open URLs in browser
- command: regular shell commands

Use these tools to accomplish the task!`,
  );

  console.log("Agent Response:");
  logAgentResponse(response);
  console.log("\n" + "=".repeat(80) + "\n");

  // Example 2: Simple file opening
  console.log("Example 2: Open a specific file in editor\n");

  const response2 = await agent.generate(
    "Open the file 'package.json' in my code editor so I can view it.",
  );

  console.log("Agent Response:");
  logAgentResponse(response2);
  console.log("\n" + "=".repeat(80) + "\n");

  // Example 3: Terminal command
  console.log("Example 3: Run npm commands\n");

  const response3 = await agent.generate(
    `Run the following:
1. npm list (show installed packages)
2. Tell me what you see`,
  );

  console.log("Agent Response:");
  logAgentResponse(response3);
}

// Run demo
demonstrateExecuteCommand().catch(console.error);
