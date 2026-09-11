/**
 * Pool of `IrisClient` subprocesses used by the `/api/agent/chat` bridge
 * (see `./chatBridgeRouter.ts`).
 *
 * `IrisClient` only allows one active ACP session per spawned subprocess at a
 * time (`openSession` throws if a session is already open), so "pooling"
 * here means keeping a small number of warm subprocesses per
 * `workspaceRoot` and checking them in/out around each chat turn, rather
 * than pooling sessions within a single long-lived subprocess.
 *
 * Each checked-out entry gets its own `onSessionUpdate`/`onRequestPermission`
 * listeners wired up for the duration of a single turn, then reset to
 * no-ops before the entry is returned to the idle pool so a future checkout
 * starts with a clean slate.
 */
import * as acp from "@agentclientprotocol/sdk";
import { IrisClient, type SpawnedIrisClient } from "@4onstudios/iris-agent";
import { resolveIrisAgentCliPath } from "./resolveIrisAgentCli";

export type ChatOnSessionUpdate = (notification: acp.SessionNotification) => void;
export type ChatOnRequestPermission = (
  params: acp.RequestPermissionRequest,
) => Promise<acp.RequestPermissionOutcome> | acp.RequestPermissionOutcome;

type PoolEntry = {
  spawned: SpawnedIrisClient;
  workspaceRoot: string;
  listeners: {
    onSessionUpdate: ChatOnSessionUpdate;
    onRequestPermission: ChatOnRequestPermission;
  };
  idleSince?: number;
};

export type CheckedOutIrisClient = {
  entry: PoolEntry;
  /** Attach the callbacks for the in-flight turn. */
  bind: (
    onSessionUpdate: ChatOnSessionUpdate,
    onRequestPermission: ChatOnRequestPermission,
  ) => void;
  /** Return the subprocess to the idle pool (or close it if evicting). */
  release: (options?: { discard?: boolean }) => Promise<void>;
};

const MAX_PER_WORKSPACE = 3;
const MAX_IDLE_PER_WORKSPACE = 2;
const IDLE_EVICTION_MS = 10 * 60 * 1000;

const idleByWorkspace = new Map<string, PoolEntry[]>();
const activeCountByWorkspace = new Map<string, number>();
const waitQueueByWorkspace = new Map<string, Array<() => void>>();

const noopOnSessionUpdate: ChatOnSessionUpdate = () => undefined;
const noopOnRequestPermission: ChatOnRequestPermission = () => ({
  outcome: "cancelled",
});

const getActiveCount = (workspaceRoot: string): number =>
  activeCountByWorkspace.get(workspaceRoot) ?? 0;

const setActiveCount = (workspaceRoot: string, count: number): void => {
  if (count <= 0) {
    activeCountByWorkspace.delete(workspaceRoot);
  } else {
    activeCountByWorkspace.set(workspaceRoot, count);
  }
};

const spawnEntry = async (workspaceRoot: string): Promise<PoolEntry> => {
  const listeners = {
    onSessionUpdate: noopOnSessionUpdate,
    onRequestPermission: noopOnRequestPermission,
  };
  const spawned = await IrisClient.spawn({
    command: process.execPath,
    args: [resolveIrisAgentCliPath(), "--workspace", workspaceRoot, "--acp"],
    cwd: workspaceRoot,
    clientName: "iris-chat-bridge",
    onSessionUpdate: (notification) => listeners.onSessionUpdate(notification),
    onRequestPermission: (params) => listeners.onRequestPermission(params),
  });
  return { spawned, workspaceRoot, listeners };
};

const closeEntry = async (entry: PoolEntry): Promise<void> => {
  try {
    await entry.spawned.client.close();
  } catch {
    // Best-effort cleanup; the subprocess may have already exited.
  }
};

const dequeueWaiter = (workspaceRoot: string): void => {
  const queue = waitQueueByWorkspace.get(workspaceRoot);
  const next = queue?.shift();
  if (queue && queue.length === 0) {
    waitQueueByWorkspace.delete(workspaceRoot);
  }
  next?.();
};

const waitForSlot = (workspaceRoot: string): Promise<void> =>
  new Promise((resolve) => {
    const queue = waitQueueByWorkspace.get(workspaceRoot) ?? [];
    queue.push(resolve);
    waitQueueByWorkspace.set(workspaceRoot, queue);
  });

/**
 * Checks out a warm (or newly spawned) `IrisClient` subprocess for the given
 * workspace. Callers must always call `release()` when done, even on error
 * paths, or the workspace's concurrency slot will leak.
 */
export const checkoutIrisClient = async (
  workspaceRoot: string,
): Promise<CheckedOutIrisClient> => {
  for (;;) {
    const idle = idleByWorkspace.get(workspaceRoot);
    const reusable = idle?.pop();
    if (reusable) {
      if (idle && idle.length === 0) {
        idleByWorkspace.delete(workspaceRoot);
      }
      setActiveCount(workspaceRoot, getActiveCount(workspaceRoot) + 1);
      return buildHandle(reusable);
    }

    if (getActiveCount(workspaceRoot) < MAX_PER_WORKSPACE) {
      setActiveCount(workspaceRoot, getActiveCount(workspaceRoot) + 1);
      try {
        const entry = await spawnEntry(workspaceRoot);
        return buildHandle(entry);
      } catch (error) {
        setActiveCount(workspaceRoot, getActiveCount(workspaceRoot) - 1);
        dequeueWaiter(workspaceRoot);
        throw error;
      }
    }

    await waitForSlot(workspaceRoot);
  }
};

const buildHandle = (entry: PoolEntry): CheckedOutIrisClient => ({
  entry,
  bind: (onSessionUpdate, onRequestPermission) => {
    entry.listeners.onSessionUpdate = onSessionUpdate;
    entry.listeners.onRequestPermission = onRequestPermission;
  },
  release: async (options) => {
    entry.listeners.onSessionUpdate = noopOnSessionUpdate;
    entry.listeners.onRequestPermission = noopOnRequestPermission;
    setActiveCount(entry.workspaceRoot, getActiveCount(entry.workspaceRoot) - 1);

    const discard = options?.discard ?? false;
    const idle = idleByWorkspace.get(entry.workspaceRoot) ?? [];
    if (!discard && idle.length < MAX_IDLE_PER_WORKSPACE) {
      entry.idleSince = Date.now();
      idle.push(entry);
      idleByWorkspace.set(entry.workspaceRoot, idle);
    } else {
      await closeEntry(entry);
    }

    dequeueWaiter(entry.workspaceRoot);
  },
});

let evictionTimer: NodeJS.Timeout | undefined;

const sweepIdleEntries = (): void => {
  const now = Date.now();
  for (const [workspaceRoot, idle] of idleByWorkspace.entries()) {
    const keep: PoolEntry[] = [];
    for (const entry of idle) {
      if (entry.idleSince && now - entry.idleSince > IDLE_EVICTION_MS) {
        void closeEntry(entry);
      } else {
        keep.push(entry);
      }
    }
    if (keep.length === 0) {
      idleByWorkspace.delete(workspaceRoot);
    } else {
      idleByWorkspace.set(workspaceRoot, keep);
    }
  }
};

/** Starts the idle-eviction sweep; safe to call multiple times. */
export const ensureIrisClientPoolSweepRunning = (): void => {
  if (evictionTimer) return;
  evictionTimer = setInterval(sweepIdleEntries, 60 * 1000);
  evictionTimer.unref?.();
};
