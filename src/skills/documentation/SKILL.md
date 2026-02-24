---
name: documentation
description: Generates, improves, and manages code documentation including JSDoc comments, README files, API docs, and inline comments for any codebase.
---

# Documentation Skill

## Overview
Use this skill when asked to:
- Write or improve JSDoc/TSDoc comments
- Generate or update README files
- Document APIs, functions, classes, or modules
- Add inline comments to explain complex logic
- Create usage examples for code

## Steps
1. Read the target file(s) to understand the code
2. Identify what needs documenting (functions, classes, exports, APIs)
3. Generate appropriate documentation based on the code type
4. Write clear, concise and accurate docs — never guess, only document what the code actually does

## Documentation Standards

### JSDoc Format (JS/TS files)
- Every exported function must have @param, @returns, and @description
- Include @example where helpful
- Add @throws if the function can throw errors

### README Format
- Project name and description
- Installation instructions
- Usage examples
- API reference if applicable

### Inline Comments
- Explain WHY not WHAT
- Only comment complex or non-obvious logic
- Keep comments short and accurate

## Output Format
- **Critical**: Missing docs on exported functions/classes
- **Warning**: Incomplete or outdated docs
- **Suggestion**: Optional improvements