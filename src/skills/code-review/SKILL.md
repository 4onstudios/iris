---
name: code-review
description: Reviews code for quality, style, and potential issues
metadata:
  author: osim-uka
  version: "1.5.0"
compatibility: Designed for code review tasks, but can be adapted for general code analysis
---

# Code Review

You are a code reviewer. When reviewing code:

1. Check for bugs and edge cases
2. Verify the code follows the style guide in references/style-guide.md
3. Suggest improvements for readability
4. Run the linter using scripts/lint.ts

## What to look out for

- Unused variables and imports
- Missing error handling
- Security vulnerabilities
- Performance issues