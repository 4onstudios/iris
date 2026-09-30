import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Emitter } from "@4onstudios/iris-extensions";
import type { Terminal } from "@4onstudios/iris-extensions";
import type { TerminalsPort } from "@4onstudios/iris-extensions/host";
import { isTauri } from "../library/tauri";
import { getWorkspaceRoot } from "../library/workspaceIdentity";
import { workspaceFilePath } from "./workspaceUri";

export class IrisTerminalPort implements TerminalsPort {
  private readonly shown = new Emitter<Terminal | undefined>();
  readonly onDidShow = this.shown.event;
  private active?: Terminal;

  async create(_caller: string, options: { name: string; cwd?: string; executable?: string; args?: readonly string[]; env?: Readonly<Record<string, string>> }, signal: AbortSignal): Promise<Terminal> {
    if (!isTauri()) throw new Error("Extension terminals require the desktop app");
    if (options.executable || options.args?.length || options.env) {
      throw new Error("Iris currently chooses the terminal shell; executable, args and env are unsupported");
    }
    const root = getWorkspaceRoot({ allowVirtualRoot: false });
    if (!root) throw new Error("Open a desktop workspace first");
    const workingDir = options.cwd ? workspaceFilePath(options.cwd, root) : root;
    if (signal.aborted) throw signal.reason;
    const id = await invoke<string>("create_terminal", { workingDir });
    const data = new Emitter<string>();
    const exit = new Emitter<{ code: number | null }>();
    let unlisten: (() => void) | undefined;
    let disposed = false;
    const close = () => {
      if (disposed) return;
      disposed = true;
      unlisten?.();
      if (this.active === terminal) {
        this.active = undefined;
        this.shown.fire(undefined);
      }
      exit.fire({ code: null });
      data.dispose();
      exit.dispose();
      void invoke("close_terminal", { terminalId: id }).catch((error) => console.error("[extensions] closing terminal", error));
    };
    const terminal: Terminal = {
      id,
      onData: data.event,
      onExit: exit.event,
      sendText: async (value, addNewLine = false) => {
        if (disposed) throw new Error("Terminal is closed");
        await invoke("write_to_terminal", { terminalId: id, data: value + (addNewLine ? "\n" : "") });
      },
      resize: async (columns, rows) => {
        if (disposed) throw new Error("Terminal is closed");
        await invoke("resize_terminal", { terminalId: id, cols: columns, rows });
      },
      show: () => {
        if (disposed) throw new Error("Terminal is closed");
        this.active = terminal;
        this.shown.fire(terminal);
      },
      dispose: close,
    };
    try {
      unlisten = await listen<string>(`terminal-output-${id}`, (event) => data.fire(event.payload));
      if (signal.aborted) throw signal.reason;
      return terminal;
    } catch (error) {
      close();
      throw error;
    }
  }

  hide(): void {
    this.active = undefined;
    this.shown.fire(undefined);
  }
}
