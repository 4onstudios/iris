---
name: typescript-upgrade
description: Upgrade dependencies and resolve breaking changes automatically with version compatibility checks.
---

# TypeScript Upgrade Skill

Manage dependency updates and resolve version conflicts.

## Capabilities

- **Dependency Scanning**: Identify outdated packages
- **Version Resolution**: Find compatible versions
- **Breaking Change Detection**: Identify API changes
- **Migration Assistance**: Guide through breaking changes
- **Type Checking**: Verify TypeScript compatibility

## When to Use

Use this skill when the user asks to:

- "Upgrade all dependencies"
- "Update TypeScript to the latest version"
- "Resolve this dependency conflict"
- "Migrate from React 17 to 18"
- "Update packages while maintaining stability"

## Workflow

1. Scan package.json and lock files
2. Identify available updates
3. Check for breaking changes
4. Plan upgrade path
5. Update packages incrementally
6. Run type checking
7. Update imports/APIs as needed
8. Test application
9. Commit changes

## Breaking Changes to Check

- **TypeScript**: Check for deprecated types and APIs
- **React**: Version-specific changes
- **Node.js**: Runtime API changes
- **Build Tools**: Configuration changes
- **Dependencies**: API removals or renames

## Safety Measures

- Always review breaking changes first
- Upgrade in stages (minor → minor → major)
- Run full test suite after each upgrade
- Check changelogs and migration guides
- Pin versions initially, then gradually relax

## Output

- List of updates with versions
- Breaking changes identified
- Migration steps required
- Type errors (if any)
- Test results
