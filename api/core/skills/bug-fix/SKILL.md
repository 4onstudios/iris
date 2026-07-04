---
name: bug-fix
description: Diagnose and fix real bugs by reproducing issues, identifying root cause, applying targeted code changes, and validating with tests.
---

# Bug Fix Skill

Resolve bugs end-to-end with minimal guesswork.

## Capabilities

- **Reproduction-first workflow**: verify the issue before changing code
- **Root-cause analysis**: trace failures to specific code paths
- **Targeted patches**: apply the smallest safe fix
- **Validation**: run relevant tests/build checks after changes
- **Regression prevention**: add/adjust tests when appropriate

## When to Use

Use this skill when the user asks to:

- "Fix this bug"
- "This feature is broken"
- "Why is this failing?"
- "Resolve this runtime/compile/test error"
- "Patch this issue and verify"

## Workflow

1. Gather evidence (error text, logs, stack traces, failing test)
2. Reproduce issue locally (or isolate deterministic trigger)
3. Identify root cause in code
4. Implement minimal fix
5. Validate with focused tests/lint/build
6. Confirm no obvious regressions
7. Summarize fix and verification

## Best Practices

- Prefer precise fixes over broad refactors
- Avoid changing unrelated behavior
- Preserve existing conventions and patterns
- Keep user-facing communication short and concrete
- If not reproducible, state assumptions and next checks clearly
