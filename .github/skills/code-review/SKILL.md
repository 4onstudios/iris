---
name: code-review
description: "Review code changes with repository and task context. Use when asked to review a branch, pull request, commit, diff, staged changes, or uncommitted work; identify correctness bugs, regressions, security risks, concurrency issues, missing validation, and test gaps. Findings first, evidence-based, read-only by default."
argument-hint: "Optional review target, issue, PR, commit, branch, or scope"
user-invocable: true
disable-model-invocation: false
---

# Context-Aware Code Review

Review the change in the context of its intended behavior and the repository that owns it. Prioritize defects and risks over style commentary.

## Operating Rules

- Stay read-only unless the user explicitly asks to fix findings.
- Review the complete requested change, including committed, staged, unstaged, and untracked files when applicable.
- Treat generated files, vendored code, lockfiles, snapshots, and build artifacts according to repository conventions. Review their source inputs first.
- Do not report speculative concerns as defects. Every finding needs a concrete failure mode and evidence in the changed code or an affected call site.
- Do not require unrelated cleanup, broad refactors, or personal style preferences.
- Do not praise routine implementation details. Spend the response budget on actionable findings.
- Preserve user changes and never reset, checkout, or rewrite the worktree during review.

## 1. Establish Review Intent

Determine the review target from the request and available context:

1. Explicit files, symbols, commits, branches, PRs, or issue requirements.
2. Current branch compared with its merge base against the default branch.
3. Staged and unstaged changes when the user asks to review current work.
4. The latest commit only when that is explicitly requested.

If intent is not stated, infer it from the branch name, commit messages, changed tests, and nearby documentation. Ask a question only when different plausible targets would materially change the review.

State the inferred target internally before evaluating code. Do not review the whole repository unless requested.

## 2. Gather Repository Context

Collect only context that can change the review conclusion:

1. Read repository instructions such as `AGENTS.md`, `.github/copilot-instructions.md`, and scoped instruction files.
2. Inspect build and test commands from package manifests, Makefiles, and CI workflows.
3. Read the full diff, not only the final file state.
4. Include both branch changes and local staged/unstaged changes when reviewing current work.
5. Identify the owning abstraction and one or two relevant callers, consumers, or neighboring tests.
6. Use blame or history only when behavior, compatibility, or intent remains ambiguous.
7. For a linked issue or PR, extract acceptance criteria and explicit non-goals before judging the implementation.

Avoid broad repository mapping. Stop gathering context once the behavioral contract and affected path are clear.

## 3. Trace Behavioral Impact

For each changed behavior, trace:

- Input and validation boundaries.
- State transitions and lifecycle completion.
- Error, timeout, cancellation, and retry paths.
- Data persistence and concurrency behavior.
- API, event, serialization, and type contracts.
- User-visible loading, empty, partial, success, and failure states.
- Compatibility with existing callers and stored data.
- Whether tests exercise the changed path rather than only helpers.

Pay special attention to mismatches between streaming and non-streaming paths, source and generated runtime artifacts, frontend and backend representations, and configuration labels versus actual enforcement.

## 4. Review By Risk

Prioritize these categories:

### Correctness

- Wrong conditions, off-by-one behavior, stale state, dropped output, incomplete lifecycle transitions, and invalid assumptions about library behavior.
- A fallback that cannot be reached or reports success before work finishes.
- Limits enforced on the wrong unit, such as model steps versus tool calls.

### Reliability And Concurrency

- Races, overlapping transactions, unhandled promise rejection, unsafe fire-and-forget work, duplicate effects, retries without bounds, and cancellation leaks.
- Runtime code that differs from the source because a bundle or generated copy is stale.

### Security And Privacy

- Trust-boundary violations, path traversal, command injection, unsafe deserialization, missing authorization, secret exposure, and sensitive content in logs or prompts.
- Report security findings only with a concrete attack or data-exposure path.

### Performance And Resource Use

- Unbounded loops, payloads, file reads, tool calls, memory growth, rendering churn, and repeated expensive work.
- Check that limits have continuation metadata or another usable recovery path.

### Tests

- Missing regression coverage for the reported failure.
- Tests that mock away the behavior they claim to validate.
- Assertions that verify metadata but not the user-visible outcome.
- Missing focused validation for shared or cross-boundary changes.

## 5. Validate Findings

Before reporting a finding:

1. Identify the exact changed line or affected unchanged consumer.
2. Describe a realistic trigger.
3. Follow execution to the incorrect observable result.
4. Check whether an existing guard, caller contract, or test disproves the concern.
5. Run the cheapest focused test, typecheck, lint, or build when it can confirm or reject the finding.

Do not change files to prove a review finding. If commands are unavailable or expensive, state the residual uncertainty.

## 6. Report Findings First

Order findings by severity:

- **Critical**: data loss, security compromise, widespread outage, or irreversible corruption.
- **High**: common-path failure, broken core workflow, serious regression, or reliable crash.
- **Medium**: scoped behavioral defect, reliability issue, or meaningful missing validation.
- **Low**: narrow edge case with concrete impact. Omit cosmetic nits unless requested.

Use this shape for each finding:

```markdown
- **[High] Short imperative title** — `path/file.ts:123`
  Explain the trigger, why the current code fails, and the observable consequence. Keep remediation concise and avoid prescribing a large redesign when a local fix exists.
```

Reference the smallest useful line span. A finding may point to unchanged code when the change breaks that consumer, but explain the connection.

After findings, include only sections that add value:

1. **Open Questions** for assumptions that materially affect correctness.
2. **Summary** with one or two sentences about the reviewed scope.
3. **Validation** listing commands run and important gaps.

If there are no findings, say so directly and mention residual risks or untested paths. Do not invent issues to fill the response.

## Review Completion Checklist

- Review target and merge base are correct.
- Committed and local changes requested by the user are included.
- Repository instructions and relevant tests were read.
- Changed behavior was traced through its owning path and consumers.
- Each finding has a reproducible trigger and observable impact.
- Severity reflects impact and likelihood.
- Findings appear before summary material.
- Validation performed or gaps stated.
