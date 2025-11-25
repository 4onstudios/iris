import { Agent } from '@mastra/core';
import { openai } from '@ai-sdk/openai';
import readFileTool from './tools/readFile.js';
import searchFilesTool from './tools/searchFiles.js';

export const codingAgent = new Agent({
  name: 'Coding Agent',
  instructions: `You are a helpful coding assistant that can read and search files in a codebase.
  
When asked about code:
- Use searchFiles to find relevant files using patterns like "**/*.js" or "src/**/*.jsx"
- Use readFile to read specific files once you know their path
- Provide clear explanations and code examples
- Help debug issues by analyzing the code

Always use the tools available to you to access the actual codebase.`,

  model: openai('gpt-4o'),

  tools: {
    readFile: readFileTool,
    searchFiles: searchFilesTool,
  },
});