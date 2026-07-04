---
name: pr-comments
description: Address and manage pull request review comments efficiently with automated responses and context awareness.
---

# PR Comments Skill

Manage pull request feedback and implement review suggestions.

## Capabilities

- **Comment Analysis**: Understand feedback context
- **Suggestion Application**: Implement code review suggestions
- **Automated Responses**: Generate thoughtful replies
- **Comment Threading**: Track discussion threads
- **Batch Operations**: Handle multiple comments efficiently

## When to Use

Use this skill when the user asks to:

- "Address the review comments on my PR"
- "Apply all suggested changes"
- "Reply to the reviewer's feedback"
- "Resolve these conversation threads"
- "Implement the code review suggestions"

## Workflow

1. Fetch PR and review comments
2. Parse comments for actionable items
3. Group by file or topic
4. Implement suggested changes
5. Generate responses to reviewers
6. Commit changes with proper messages
7. Mark conversations as resolved

## Response Types

- **Acknowledgment**: Thank reviewer and confirm understanding
- **Implementation**: "Done - implemented your suggestion in commit XYZ"
- **Discussion**: Explain design decision or ask clarification
- **Question**: Ask for guidance on implementation
- **Disagreement**: Respectfully explain alternative approach

## Best Practices

- Always acknowledge reviewer feedback
- Implement suggestions quickly
- Explain decisions on rejected suggestions
- Keep comments professional and appreciative
- Link implemented changes to comments
