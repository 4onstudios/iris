---
name: search-integration
description: Search across workspace files with real-time filtering and result navigation.
---

# Search Integration Skill

Find code and files efficiently using VS Code's search capabilities.

## Capabilities

- **Full-text Search**: Search entire workspace
- **Pattern Matching**: Regex support for advanced searches
- **File Filtering**: Search specific file types or patterns
- **Result Navigation**: Quick jump to matches
- **Context Preview**: See surrounding code for matches

## When to Use

Use this skill when the user asks to:

- "Find all instances of this function"
- "Search for files containing this pattern"
- "Find all imports of this module"
- "Locate all TODO comments"
- "Search for deprecated code patterns"

## Workflow

1. Parse user's search intent
2. Build appropriate search query (plain text or regex)
3. Execute search across workspace
4. Filter results if needed
5. Navigate to relevant matches
6. Show context and line numbers

## Best Practices

- Use regex for complex pattern matching
- Include file type filters for efficiency
- Show at least 3-5 lines of context around matches
- Sort results by relevance or line number
- Highlight matching patterns in results
