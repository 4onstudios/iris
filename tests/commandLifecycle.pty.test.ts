/**
 * @jest-environment node
 */
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { CommandLifecycle } from "../src/terminal/commandLifecycle";

const nativeTest = process.platform === "darwin" ? it : it.skip;

nativeTest(
  "tracks a real native zsh command past 25 seconds until it exits",
  async () => {
    const source = readFileSync(
      path.join(process.cwd(), "src-tauri/src/terminal.rs"),
      "utf8",
    );
    const script = source.match(
      /fn build_zsh_integration_script\(\) -> String \{\s*r#"([\s\S]*?)"#/,
    );
    if (!script) throw new Error("Native zsh integration script was not found");
    const directory = mkdtempSync(
      path.join(tmpdir(), "iris-command-lifecycle-"),
    );
    const homeDirectory = mkdtempSync(
      path.join(tmpdir(), "iris-command-lifecycle-home-"),
    );
    mkdirSync(homeDirectory, { recursive: true });
    writeFileSync(path.join(directory, ".zshrc"), script[1]);
    const child = spawn(
      "/usr/bin/expect",
      [
        "-c",
        `
    set timeout -1
    spawn -noecho /bin/zsh -i
    fconfigure stdin -blocking 0 -translation binary
    fileevent stdin readable {
      set input [read stdin]
      if {[string length $input] > 0} { send -- $input }
    }
    expect eof
  `,
      ],
      {
        cwd: directory,
        env: {
          ...process.env,
          HOME: homeDirectory,
          ZDOTDIR: directory,
          TERM: "xterm-256color",
        },
        stdio: "pipe",
      },
    );
    const closed = once(child, "close");
    const lifecycle = new CommandLifecycle();
    let output = "";
    let ready: (() => void) | undefined;
    const startup = new Promise<void>((resolve, reject) => {
      ready = resolve;
      child.once("error", reject);
      child.once("close", (code) =>
        reject(
          new Error(`Native shell exited before startup (${code}): ${output}`),
        ),
      );
    });
    child.stdout.on("data", (chunk: Buffer) => {
      const text = chunk.toString();
      output = (output + text).slice(-20000);
      lifecycle.output("native-terminal", text);
      if (output.includes("\x1b]633;P;Cwd=")) ready?.();
    });
    child.stderr.on("data", (chunk: Buffer) => {
      output += chunk.toString();
    });
    const startupTimer = setTimeout(() => child.kill("SIGTERM"), 10000);
    try {
      await startup;
      clearTimeout(startupTimer);
      const command = "sleep 40; printf 'finished\\n'";
      const startedAt = Date.now();
      lifecycle.start({
        taskId: "native-command",
        terminalId: "native-terminal",
        command,
        commandMarkerId: 1,
        status: "running",
        startedAt,
        updatedAt: startedAt,
      });
      child.stdin.write(`${command}\n`);
      expect(
        await lifecycle.wait("native-command", { timeoutMs: 25000 }),
      ).toMatchObject({
        completed: false,
        timedOut: true,
      });
      expect(lifecycle.getTask("native-command")?.finishedAt).toBeUndefined();
      const result = await lifecycle.wait("native-command", {
        timeoutMs: 25000,
      });
      expect(result).toMatchObject({
        completed: true,
        exitCode: 0,
        timedOut: false,
      });
      expect(result.output).toContain("finished");
      expect(Date.now() - startedAt).toBeGreaterThanOrEqual(39000);
    } finally {
      clearTimeout(startupTimer);
      child.stdin.write("\x03exit\n");
      const killTimer = setTimeout(() => child.kill("SIGTERM"), 1000);
      await closed;
      clearTimeout(killTimer);
      rmSync(directory, { recursive: true, force: true });
      rmSync(homeDirectory, { recursive: true, force: true });
    }
  },
  60000,
);
