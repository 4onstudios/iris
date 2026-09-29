import { AcpClient } from "./acpClient";

/** Interval for noticing that our parent (the desktop app) went away. */
const ORPHAN_CHECK_INTERVAL_MS = 5_000;
/** Upper bound on agent cleanup before we exit anyway, so shutdown cannot hang. */
const SHUTDOWN_TIMEOUT_MS = 5_000;

/**
 * Tears down spawned ACP agents when this server stops.
 *
 * Without this, every restart leaves the agent child processes behind (Codex in
 * particular keeps a long-lived `codex app-server` alive), so process trees pile
 * up for as long as the machine is up. `tauri dev` also force-kills the app on
 * rebuild without running its exit hook, which orphans this server itself — so
 * additionally poll for re-parenting to init and shut down when it happens.
 */
export const installAgentShutdownHandlers = (
  server: { close: () => unknown },
  runtime: NodeJS.Process = process,
): void => {
  let shuttingDown = false;

  const shutdown = async (reason: string, exitCode: number): Promise<void> => {
    if (shuttingDown) {
      return;
    }
    shuttingDown = true;
    console.log(`[server] Shutting down (${reason}); stopping agent processes…`);

    let timeout: ReturnType<typeof setTimeout> | undefined;
    try {
      await Promise.race([
        AcpClient.closeAll(),
        new Promise<void>((resolve) => {
          timeout = setTimeout(resolve, SHUTDOWN_TIMEOUT_MS);
        }),
      ]);
    } catch (error) {
      console.warn("[server] Failed to stop agent processes cleanly:", error);
    } finally {
      if (timeout) {
        clearTimeout(timeout);
      }
    }

    try {
      server.close();
    } catch {
      // Already closing; the exit below is what matters.
    }
    runtime.exit(exitCode);
  };

  // Fatal failures cannot resume normal operation. Give ACP children the same
  // bounded cleanup as signals before exiting for the desktop watchdog restart.
  runtime.on("uncaughtException", (error) => {
    console.error("[server] Uncaught exception, terminating process:", error);
    void shutdown("uncaught exception", 1);
  });
  runtime.on("unhandledRejection", (reason) => {
    console.error("[server] Unhandled rejection, terminating process:", reason);
    void shutdown("unhandled rejection", 1);
  });

  for (const signal of ["SIGTERM", "SIGINT", "SIGHUP"] as const) {
    runtime.on(signal, () => {
      void shutdown(signal, 0);
    });
  }

  const initialParentPid = runtime.ppid;
  if (initialParentPid > 1) {
    const orphanTimer = setInterval(() => {
      if (runtime.ppid === initialParentPid) {
        return;
      }
      clearInterval(orphanTimer);
      void shutdown("parent process exited", 0);
    }, ORPHAN_CHECK_INTERVAL_MS);
    orphanTimer.unref?.();
  }
};
