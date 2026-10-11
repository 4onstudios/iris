# Contributing to AIRIS

Thanks for your interest in contributing to AIRIS! We're excited to have you help make AI-native coding accessible to everyone.

## Code of Conduct

Be respectful, inclusive, and constructive. We're building a community where all contributors feel welcome.

## How to Contribute

### Reporting Bugs

Found a bug? Help us fix it:

1. **Check existing issues** — search GitHub Issues to avoid duplicates
2. **Include details:**
   - What you were doing
   - What you expected to happen
   - What actually happened
   - Environment (desktop/web, OS, browser, etc.)
   - Error logs or stack traces (if available)
3. **Include reproduction steps** — ideally a minimal example we can run

**Example bug report:**
```
**Describe the bug:**
MCP server connection fails when command path contains spaces

**To reproduce:**
1. Add MCP server with command: `/usr/local/my tools/server`
2. Click "Discover Tools"
3. See error: "ENOENT: command not found"

**Expected:**
Server connects successfully (or gives clear path quoting instructions)

**Environment:**
- Desktop (Tauri)
- macOS 14.2
- AIRIS v0.5.0
```

### Requesting Features

Have an idea? We'd love to hear it:

1. **Check the roadmap** — [GitHub Projects](https://github.com/4onstudios/iris/projects) to see planned work
2. **Post in Discussions** — [Discussions tab](https://github.com/4onstudios/iris/discussions) is great for early-stage ideas
3. **Open an Issue** with:
   - Problem you're trying to solve
   - Proposed solution
   - Why it matters to you
   - Any alternatives you've considered

### Submitting Code

#### First-Time Contributors

Look for issues labeled **`good-first-issue`** or **`help-wanted`**. These are scoped to be manageable for newcomers.

#### Development Setup

1. **Clone the repository:**
   ```bash
   git clone https://github.com/4onstudios/iris.git
   cd iris
   ```

2. **Install dependencies:**
   ```bash
   npm install
   ```

3. **Check Node version:**
   ```bash
   npm run check:node-version
   ```
   (AIRIS requires Node.js 26.4.0 or newer)

4. **Start development server:**
   ```bash
   # Web development (browser)
   npm run dev
   
   # Desktop development (Tauri)
   npm run tauri:dev
   ```

5. **Run tests:**
   ```bash
   npm test
   ```

6. **Lint and format:**
   ```bash
   npm run lint
   npm run format
   ```

#### Making Changes

1. **Create a feature branch:**
   ```bash
   git checkout -b fix/bug-name
   # or
   git checkout -b feat/feature-name
   ```

2. **Write code:**
   - Follow existing code style (ESLint + Prettier configured in repo)
   - Add tests for new features
   - Update TypeScript types
   - Comment complex logic

3. **Test your changes:**
   ```bash
   npm test                    # Run all tests
   npm test -- --watch        # Watch mode
   npm run lint               # Check linting
   ```

4. **Commit with clear messages:**
   ```bash
   git commit -m "fix: MCP server handles spaces in paths"
   git commit -m "feat: add keyboard shortcut Cmd+Shift+M for MCP inspector"
   ```
   Use conventional commits: `fix:`, `feat:`, `docs:`, `test:`, `refactor:`

5. **Push to your fork and open a Pull Request:**
   ```bash
   git push origin fix/bug-name
   ```
   Then open PR on GitHub with:
   - Clear title referencing the issue
   - Description of what changed and why
   - Link to related issue(s)
   - Screenshots for UI changes

#### PR Review Process

- **CI checks must pass** (tests, linting, builds)
- **At least one review** before merge
- **Keep PRs focused** — one feature or fix per PR
- **Respond to feedback promptly**
- Maintainers will merge when ready

### Documentation Contributions

Docs are critical to adoption:

1. **Update README** — if behavior changes, update docs
2. **Add tutorials** — in `/docs/tutorials/`
3. **Improve API docs** — JSDoc comments in code
4. **Fix typos** — always welcome!

**Documentation areas:**
- `/docs/DEVELOPMENT.md` — dev setup
- `/docs/ARCHITECTURE.md` — system design
- `/docs/MCP_GUIDE.md` — Model Context Protocol deep dive
- `/docs/EXAMPLES.md` — real-world use cases
- README quick start section

### Testing

We use Jest for tests. When adding features:

```typescript
// ✅ Good: test both happy path and edge cases
describe("MCP server discovery", () => {
  it("discovers tools from valid server", async () => {
    const result = await discoverTools(validServer);
    expect(result.tools).toHaveLength(3);
  });

  it("handles ENOENT errors gracefully", async () => {
    const result = await discoverTools(missingCommand);
    expect(result.error).toContain("command not found");
  });
});
```

Run tests:
```bash
npm test
npm test -- agent.mcpSettings  # specific file
```

### Code Style

- **TypeScript** — prefer types over `any`
- **Formatting** — Prettier handles this (`npm run format`)
- **Linting** — ESLint configured (`npm run lint`)
- **Comments** — explain *why*, not *what*

### Git Workflow

```bash
# 1. Sync with main
git fetch origin
git rebase origin/main

# 2. Make changes & test
npm test

# 3. Keep commits clean
git rebase -i origin/main  # squash if needed

# 4. Push to your fork
git push -f origin your-branch

# 5. Open PR from GitHub UI
```

## Project Structure

```
iris/
├── src/                    # React frontend
│   ├── components/         # React components (Settings, Chat, etc.)
│   ├── library/           # Frontend logic (MCP, storage, etc.)
│   ├── hooks/             # Custom React hooks
│   └── index.tsx          # App entry
├── api/                   # Express backend
│   ├── agent.ts           # Main agent API routes
│   ├── core/              # Agent logic & LLT system
│   ├── routes/            # API routes (file, LSP, etc.)
│   └── data/              # Data models (runStore, etc.)
├── tests/                 # Jest test files
├── src-tauri/             # Tauri desktop app
│   ├── src/               # Rust backend
│   └── Cargo.toml         # Rust dependencies
├── docs/                  # Documentation
└── package.json           # npm scripts & deps
```

## Areas We Need Help With

### Good First Issues (starter-friendly)

- [ ] Improve error messages for MCP server connection failures
- [ ] Add keyboard shortcuts documentation
- [ ] Create examples for common MCP configurations
- [ ] Expand dashboard tooltips
- [ ] Add dark mode improvements

### Medium Complexity

- [ ] MCP server health checks (periodic connection validation)
- [ ] Agent retry policy UI (visual config for stream error handling)
- [ ] Cost breakdown by model in dashboard
- [ ] Export chat sessions as markdown

### High Impact

- [ ] VS Code extension integration (embed AIRIS in VS Code)
- [ ] Multi-workspace support
- [ ] Collaborative sessions
- [ ] Custom prompt templates

## Questions?

- **GitHub Discussions** — for help and questions
- **Issues** — for bugs and feature requests
- **Docs** — check [/docs](./docs) folder

## Recognition

Contributors are recognized:
- In commit history
- In release notes
- On the contributors page

Thanks for making AIRIS better! 🚀
