import { executeCommand } from "../api/core/agent/tools/executeCommand";
import { runTerminalCommand } from "../api/core/agent/tools/runTerminalCommand";
import { shouldAutoApproveTerminalCommand } from "../api/core/agent/tools/terminalAutoApprove";
import {
  parseTerminalAutoApproveRulesJson,
  saveTerminalAutoApproveRule,
  suggestTerminalAutoApproveRule,
} from "../src/library/terminalAutoApproveSettings";

describe("terminal auto approval", () => {
  it("auto-approves wrapped readonly git commands", () => {
    expect(
      shouldAutoApproveTerminalCommand(
        "timeout 30 bash -c 'cd /tmp && git status --porcelain'",
      ),
    ).toBe(true);
  });

  it("refuses wrapped dangerous inner commands", () => {
    expect(
      shouldAutoApproveTerminalCommand(
        "timeout 5 bash -cx 'sudo rm -rf /tmp/iris-auto-approve-test'",
      ),
    ).toBe(false);
  });

  it("refuses write redirections hidden inside shell wrappers", () => {
    expect(
      shouldAutoApproveTerminalCommand("bash -c 'git status > out.txt'"),
    ).toBe(false);
  });

  it("allows exact command-line rules for otherwise blocked commands", () => {
    expect(
      shouldAutoApproveTerminalCommand("node -v", {
        "/^node\\s+-v$/": { approve: true, matchCommandLine: true },
      }),
    ).toBe(true);
  });

  it("lets custom deny rules override built-in safe defaults", () => {
    expect(
      shouldAutoApproveTerminalCommand("pwd", {
        pwd: false,
      }),
    ).toBe(false);
  });

  it("auto-approves readonly PowerShell commands through shell wrappers", () => {
    expect(
      shouldAutoApproveTerminalCommand('pwsh -c "Get-Location | Out-String"'),
    ).toBe(true);
  });

  it("denies dangerous PowerShell commands", () => {
    expect(
      shouldAutoApproveTerminalCommand('pwsh -c "Remove-Item temp.txt"'),
    ).toBe(false);
  });

  it("auto-approves lockfile-only installs", () => {
    expect(
      shouldAutoApproveTerminalCommand(
        "timeout 30 bash -c 'yarn install --frozen-lockfile'",
      ),
    ).toBe(true);
  });

  it("denies sed expressions that can write or execute", () => {
    expect(
      shouldAutoApproveTerminalCommand("sed --expression 's/a/b/' file.txt"),
    ).toBe(false);
  });

  it("denies risky column width invocations", () => {
    expect(shouldAutoApproveTerminalCommand("column -c 5000")).toBe(false);
  });

  it("denies dangerous commands chained after a background operator", () => {
    expect(
      shouldAutoApproveTerminalCommand(
        "sleep 1 & rm -rf /tmp/iris-auto-approve-bg-test",
      ),
    ).toBe(false);
  });

  it("does not treat fd redirection ampersands as command separators", () => {
    expect(
      shouldAutoApproveTerminalCommand("bash -c 'echo hello 2>&1'"),
    ).toBe(true);
  });

  it("auto-runs safe wrapped commands through runTerminalCommand", async () => {
    const result = await runTerminalCommand({
      command: "bash -c 'pwd'",
      cwd: process.cwd(),
      workspaceRoot: process.cwd(),
    });

    expect(result.success).toBe(true);
    expect(result).not.toHaveProperty("status", "pending_confirmation");
  });

  it("keeps direct executeCommand calls on explicit confirmation", async () => {
    const result = await executeCommand({
      command: "pwd",
      cwd: process.cwd(),
      workspaceRoot: process.cwd(),
    });

    expect(result).toMatchObject({
      status: "pending_confirmation",
      command: "pwd",
    });
  });

  it("still requests confirmation for unmatched terminal commands", async () => {
    const result = await runTerminalCommand({
      command: "node -v",
      cwd: process.cwd(),
      workspaceRoot: process.cwd(),
    });

    expect(result).toMatchObject({
      status: "pending_confirmation",
      command: "node -v",
    });
  });

  it("applies custom allow rules through runTerminalCommand params", async () => {
    const result = await runTerminalCommand({
      command: "node -v",
      cwd: process.cwd(),
      workspaceRoot: process.cwd(),
      autoApproveRules: {
        "/^node\\s+-v$/": { approve: true, matchCommandLine: true },
      },
    });

    expect(result.success).toBe(true);
    expect(result).not.toHaveProperty("status", "pending_confirmation");
  });

  it("parses settings JSON for terminal auto-approve rules", () => {
    const parsed = parseTerminalAutoApproveRulesJson(
      '{"pwd":false,"/^node\\\\s+-v$/":{"approve":true,"matchCommandLine":true}}',
    );

    expect(parsed.error).toBeUndefined();
    expect(parsed.rules).toEqual({
      pwd: false,
      "/^node\\s+-v$/": { approve: true, matchCommandLine: true },
    });
  });

  it("suggests a narrow subcommand rule for wrapped git status", () => {
    expect(
      suggestTerminalAutoApproveRule(
        "timeout 30 bash -c 'cd /tmp && git status -sb'",
      ),
    ).toEqual({
      ruleKey: "git status",
      ruleValue: true,
      strategy: "narrow",
    });
  });

  it("suggests a narrow sub-sub-command rule for npm run build", () => {
    expect(
      suggestTerminalAutoApproveRule("bash -c 'npm run build -- --watch'"),
    ).toEqual({
      ruleKey: "npm run build",
      ruleValue: true,
      strategy: "narrow",
    });
  });

  it("falls back to an exact rule when command uses background chaining", () => {
    expect(
      suggestTerminalAutoApproveRule("sleep 1 & echo done"),
    ).toEqual({
      ruleKey: "/^sleep 1 & echo done$/",
      ruleValue: { approve: true, matchCommandLine: true },
      strategy: "exact",
    });
  });

  it("does not split on redirection ampersands when suggesting rules", () => {
    expect(
      suggestTerminalAutoApproveRule("bash -c 'echo hello 2>&1'"),
    ).toEqual({
      ruleKey: "echo",
      ruleValue: true,
      strategy: "narrow",
    });
  });

  it("falls back to an exact command-line rule for dangerous interpreter commands", () => {
    expect(suggestTerminalAutoApproveRule("node -v")).toEqual({
      ruleKey: "/^node -v$/",
      ruleValue: { approve: true, matchCommandLine: true },
      strategy: "exact",
    });
  });

  it("persists the inferred narrow rule when saving", () => {
    const storage = {
      map: new Map<string, string>(),
      getItem(key: string) {
        return this.map.get(key) ?? null;
      },
      setItem(key: string, value: string) {
        this.map.set(key, value);
      },
    };

    const saved = saveTerminalAutoApproveRule(
      "timeout 30 bash -c 'cd /tmp && git status -sb'",
      storage,
    );

    expect(saved).toMatchObject({
      ruleKey: "git status",
      ruleValue: true,
      strategy: "narrow",
    });
  });
});