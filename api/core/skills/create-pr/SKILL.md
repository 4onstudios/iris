---
name: create-pr
description: Generate and submit pull requests with proper formatting, descriptions, and configuration options.
---

# Create PR Skill

Generate pull requests with complete descriptions and proper configuration.

## Capabilities

- **PR Description Generation**: Create detailed descriptions
- **Branch Management**: Create and manage feature branches
- **Template Usage**: Follow repository PR templates
- **Linked Issues**: Connect PRs to related issues
- **Draft Mode**: Create draft PRs for early feedback

## When to Use

Use this skill when the user asks to:

- "Create a pull request for these changes"
- "Open a PR with my changes"
- "Make a draft PR for early review"
- "Create a PR that fixes issue #123"
- "Submit my work as a pull request"

## PR Template

A good PR description includes:

```
## Description
Brief summary of changes

## Type of Change
- [ ] Bug fix
- [ ] New feature
- [ ] Breaking change
- [ ] Documentation update

## Related Issues
Fixes #(issue number)

## Testing
How was this tested?

## Checklist
- [ ] Code follows style guide
- [ ] Self-review completed
- [ ] Comments added for complex logic
- [ ] Documentation updated
- [ ] Tests added/updated
```

## Workflow

1. Ensure code is committed and pushed
2. Generate or select PR template
3. Create title and description
4. Link related issues
5. Set reviewers and labels
6. Choose draft or ready status
7. Submit PR

## Best Practices

- Use clear, descriptive titles
- Explain why changes were made
- Reference related issues
- Keep PRs focused and manageable
- Add screenshots for UI changes
- Request appropriate reviewers
