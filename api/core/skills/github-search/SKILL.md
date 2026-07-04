---
name: github-search
description: Form and execute advanced GitHub search queries with support for complex filters and operators.
---

# GitHub Search Skill

Perform powerful GitHub searches to find issues, PRs, code, and discussions.

## Capabilities

- **Advanced Query Syntax**: Complex filters and operators
- **Multi-filter Search**: Organization, user, label, state
- **Code Search**: Find specific code patterns
- **Repository Search**: Search across organizations
- **Topic Search**: Find discussions and conversations

## When to Use

Use this skill when the user asks to:

- "Search for issues about authentication"
- "Find all closed PRs from last month"
- "Search for code using this pattern"
- "Look for issues with the 'bug' label"
- "Find discussions about performance"

## Query Operators

- **state:open/closed**: Filter by issue/PR state
- **label:bugfix**: Filter by labels
- **author:username**: Filter by author
- **repo:owner/name**: Search specific repository
- **type:issue/pr**: Filter by type
- **language:typescript**: Filter by language (code search)
- **created:>2024-01-01**: Time-based filtering

## Workflow

1. Parse user's search intent
2. Build GitHub search query with proper syntax
3. Execute search
4. Format results for readability
5. Provide direct links to results
6. Show relevant snippets

## Best Practices

- Use specific filters to narrow results
- Combine multiple filters for precision
- Provide full GitHub URLs
- Show snippet context when possible
- Offer sorting options (newest, most commented)
