import 'dotenv/config';
import { createCodingAgent } from './index.js';

async function main() {
  const query = process.argv[2] || "Search for all JavaScript files in the src directory";

  console.log(`\nQuery: ${query}\n`);

  const codingAgent = createCodingAgent({
    modelId: 'gpt-4o',
    workspaceRoot: process.cwd(),
  });

  const result = await codingAgent.generate(query);

  console.log('Response:', result.text);

  // If you want to see tool calls
  if (result.toolCalls && result.toolCalls.length > 0) {
    console.log('\nTool Calls:', JSON.stringify(result.toolCalls, null, 2));
  }
}

main().catch(console.error);