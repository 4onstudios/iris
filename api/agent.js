import express from "express";
import { createCodingAgent } from "../src/agent/index.js";

const router = express.Router();

// POST /api/agent/chat - Send a message to the agent
router.post("/chat", async (req, res) => {
  try {
    const {
      message,
      modelId = "gpt-4o",
      filesInContext = [],
      workspaceRoot,
    } = req.body;

    if (!message) {
      return res.status(400).json({ error: "Message is required" });
    }

    // Use provided workspace root or default to current directory
    const workspacePath = workspaceRoot || process.cwd();

    // Create agent with selected model
    const agent = createCodingAgent(modelId);

    // Build context from files
    let contextInfo = `\n\n**Workspace Root:** ${workspacePath}`;

    if (filesInContext.length > 0) {
      contextInfo += `\n\n**Files in context:**\n${filesInContext
        .map((f) => `- ${f.name}: ${f.path}`)
        .join("\n")}`;
    }

    contextInfo += `\n\n**IMPORTANT:** All file paths should be relative to the workspace root: ${workspacePath}`;
    contextInfo += `\nWhen using file tools, you can use relative paths (e.g., 'src/index.js') and they will be resolved from the workspace root.`;

    // Generate response with agent
    const result = await agent.generate(`${message}${contextInfo}`, {
      maxSteps: 10, // Allow multiple tool calls
    });

    console.log("=== AGENT RESULT ===");
    console.log("Text:", result.text);
    console.log("Steps:", result.steps?.length || 0);
    console.log("Tool calls:", result.toolCalls?.length || 0);

    // Format response with tool calls if any
    let responseText = result.text || "";

    const toolCalls = [];

    // Check steps for tool execution details
    if (result.steps && result.steps.length > 0) {
      result.steps.forEach((step, index) => {
        console.log(`Step ${index}:`, step);

        // Tool calls are in the content array
        if (step.content && Array.isArray(step.content)) {
          step.content.forEach((item) => {
            if (item.type === "tool-call") {
              console.log(
                `  Tool call: ${item.toolName}`,
                item.input || item.args
              );
              toolCalls.push({
                name: item.toolName,
                args: item.input || item.args,
              });
            }
          });
        }

        // Fallback: Check toolCalls property
        if (step.toolCalls && step.toolCalls.length > 0) {
          step.toolCalls.forEach((call) => {
            console.log("  Tool call (fallback):", call.toolName, call.args);
            toolCalls.push({
              name: call.toolName,
              args: call.args,
              result: call.result,
            });
          });
        }
      });
    }

    // Fallback to top-level toolCalls if no steps
    if (
      toolCalls.length === 0 &&
      result.toolCalls &&
      result.toolCalls.length > 0
    ) {
      result.toolCalls.forEach((call) => {
        console.log("Direct tool call:", call.toolName, call.args);
        toolCalls.push({
          name: call.toolName,
          args: call.args,
        });
      });
    }

    console.log("Final tool calls count:", toolCalls.length);

    res.json({
      success: true,
      response: responseText,
      toolCalls,
      model: modelId,
    });
  } catch (error) {
    console.error("Agent error:", error);
    res.status(500).json({
      success: false,
      error: error.message || "Failed to generate response",
    });
  }
});

export default router;
