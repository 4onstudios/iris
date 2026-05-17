import "dotenv/config";
import { createCodingAgent } from "./index";

type AgentGenerateResult = {
  text: string;
  toolCalls?: unknown[];
};

type CodingAgent = {
  // eslint-disable-next-line no-unused-vars
  generate: (...args: [string]) => Promise<AgentGenerateResult>;
};

async function main() {
  const query =
    process.argv[2] || "Search for all JavaScript files in the src directory";

  console.log(`\nQuery: ${query}\n`);

  const agent = (await createCodingAgent()) as CodingAgent;
  const result = await agent.generate(query);

  console.log("Response:", result.text);

  // If you want to see tool calls
  if (result.toolCalls && result.toolCalls.length > 0) {
    console.log("\nTool Calls:", JSON.stringify(result.toolCalls, null, 2));
  }
}

main().catch((error: unknown) => {
  if (error instanceof Error) {
    console.error(`Agent error: ${error.message}`, error.stack);
  } else {
    console.error("Agent error:", error);
  }
});
