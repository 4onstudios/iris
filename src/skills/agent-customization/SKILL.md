---
name: agent-customization
description: Create, update, review, fix, or debug VS Code agent customization files and workflows.
---

# Agent Customization Skill

Manage and extend AIRIS agent capabilities with custom configurations and workflows.

## Capabilities

- **Custom Instructions**: Create `.instructions.md` files
- **Prompt Customization**: Build `.prompt.md` files
- **Agent Definitions**: Define new agents with `.agent.md`
- **Skill Creation**: Write custom `SKILL.md` files
- **Workflow Automation**: Set up multi-step agent workflows

## When to Use

Use this skill when the user asks to:

- "Create a custom agent for code review"
- "Add custom instructions to the agent"
- "Build a specialized agent for my domain"
- "Fix my agent configuration"
- "Debug why this skill isn't triggering"

## Configuration Files

- `.instructions.md`: Global agent instructions
- `.prompt.md`: System prompt customizations
- `.agent.md`: Agent definitions and modes
- `SKILL.md`: Individual skill definitions
- `copilot-instructions.md`: VS Code Copilot config

## Best Practices

- Keep instructions clear and concise
- Test new configurations incrementally
- Document custom agents well
- Use proper YAML frontmatter in SKILL.md files
- Version control all customization files
