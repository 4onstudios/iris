---
name: pr-comments
description: Address review comments on an existing pull request — implement requested changes, reply to reviewers, resolve threads. Triggers - "address review comments", "apply reviewer suggestions", "respond to PR feedback", "resolve these threads". NOT for creating a new PR (use create-pr).
---

# PR Comments

## Workflow

1. Fetch all unresolved review comments on the PR.
2. Classify each: actionable code change, question, or opinion.
3. Implement actionable changes grouped by file; keep each change scoped to what the reviewer asked.
4. Commit with messages referencing the feedback; push after user confirmation.
5. Reply per thread: "Done in <commit>" for implemented items; a brief technical rationale when respectfully declining; ask for clarification when the request is ambiguous.
6. Resolve threads only after the change is pushed or the discussion is settled.

## Rules

- Never resolve a thread you haven't addressed.
- If a suggestion would introduce a bug or conflict with another comment, say so in the reply instead of silently skipping it.
