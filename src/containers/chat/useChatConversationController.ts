import { useCallback, useEffect, useMemo, useRef, useState, type Dispatch, type MutableRefObject, type SetStateAction } from "react";
import { CompletionTracker } from "../../agent/utils/contextStore";
import { agentHeaders, resolveApiUrl } from "../../library/agentApi";
import { clearAllDiffs } from "../../library/diff";
import { getWorkspaceRoot, getWorkspaceTree } from "../../library/workspaceIdentity";
import { isTauri } from "../../library/tauri";
import { tauriImport } from "../../library/tauriImport";
import { buildContextFilePayload, getContextFileId } from "./contextFiles";
import { getContextEntryKind, getContextPreviewSource } from "./contextEntry";
import { runModelProviderPreflight } from "./providerPreflight";
import { initializeConversationSetup } from "./conversationSetup";
import { runConversationLoop } from "./conversationRunner";
import { isConfirmationFlowGuardActive } from "./commandConfirmationFlow";
import { patchAssistantMessage } from "./messageState";
import { normalizeAndDedupeToolResults } from "./finalResultProcessor";
import type { AnyRecord, ChatToolResult } from "./core";
import type { PendingKeepUndoResumeState } from "./editLifecycleActions";
import type { TerminalContext } from "../../terminal/types";
import type { ChatMessagePayload, ContextMessageAttachment } from "./chatMessagePayload";

const isDevelopment = process.env.NODE_ENV !== "production";
const TERMINAL_REF_TIMEOUT = 6000;
const TERMINAL_READY_TIMEOUT = 15000;
const DEFAULT_TERMINAL_OUTPUT_WAIT_MS = 25000;
const MAX_TERMINAL_OUTPUT_WAIT_MS = 10 * 60 * 1000;
const POST_INTERRUPT_COMPLETION_WAIT_MS = 5000;
const ATTACHMENT_PREVIEW_MAX_EDGE_PX = 240;
const MAX_PERSISTED_ATTACHMENT_PREVIEW_LENGTH = 180_000;

// Commands like `heroku login`, `gh auth login`, or `az login` legitimately
// block waiting on an out-of-band step (finishing an OAuth flow in a
// browser, entering a device code, etc.) that can easily take far longer
// than DEFAULT_TERMINAL_OUTPUT_WAIT_MS. Without this check, the ordinary
// "wait timed out -> interrupt the process" handling below would send
// Ctrl+C to a login that's still in progress and report it back to chat as
// failed, when really the user just hadn't finished signing in yet.
//
// This only matches actual login/auth subcommands - not any occurrence of
// those words in the raw command text - so things like
// `curl https://host/auth` (a URL, not a subcommand) or `sleep 100 # login`
// (a trailing comment) aren't mistaken for an interactive login and don't
// disable the ordinary timeout.
const LOGIN_SUBCOMMAND_TOKENS = new Set([
  "login",
  "signin",
  "sign-in",
  "authenticate",
]);
// Tokens that can participate in a login pattern either directly (as a
// subcommand) or as the first half of an adjacent pair (`auth login`,
// `sso login`). Used below to avoid ever mistaking one of these for an
// option's value.
const LOGIN_RELEVANT_TOKENS = new Set([
  ...LOGIN_SUBCOMMAND_TOKENS,
  "auth",
  "sso",
]);
const CHAINED_COMMAND_SEPARATOR_REGEX = /(?:&&|\|\||[;|])/;
const ENV_ASSIGNMENT_TOKEN_REGEX = /^[A-Za-z_][A-Za-z0-9_]*=/;
const OPTION_TOKEN_REGEX = /^-/;
const MAX_INTERACTIVE_COMMAND_TOKENS_TO_INSPECT = 4;

const commandSegmentLikelyRequiresInteractiveInput = (
  segment: string,
): boolean => {
  const rawTokens = segment.trim().split(/\s+/).filter(Boolean);

  // Skip inline env var assignments (FOO=bar cmd) and a leading `sudo` so
  // the executable name is the first token we inspect.
  let start = 0;
  while (
    start < rawTokens.length &&
    (rawTokens[start] === "sudo" ||
      ENV_ASSIGNMENT_TOKEN_REGEX.test(rawTokens[start]))
  ) {
    start += 1;
  }

  // Only inspect the executable and its first couple of non-option
  // arguments/subcommands, stopping at a shell comment (`#`) - matching
  // deep into a long argument list or a trailing comment is how
  // `sleep 100 # login` produced a false positive. Global options (and the
  // value that follows them, e.g. `--profile work`) are skipped entirely
  // rather than counted against this budget, so option-heavy invocations
  // like `aws --profile work sso login` still reach the login subcommand.
  const tokens: string[] = [];
  let i = start;
  while (
    i < rawTokens.length &&
    tokens.length < MAX_INTERACTIVE_COMMAND_TOKENS_TO_INSPECT
  ) {
    const rawToken = rawTokens[i];
    if (rawToken.startsWith("#")) {
      break;
    }
    if (OPTION_TOKEN_REGEX.test(rawToken)) {
      const nextToken = rawTokens[i + 1];
      const nextTokenLower = nextToken?.toLowerCase();
      // `--flag=value` carries its value inline, so the next token is
      // always a separate argument. For `--flag value` we can't know
      // whether `--flag` is a boolean switch or takes a value (that's
      // tool-specific), so only treat the next token as a consumed value
      // when it *isn't* itself part of a login pattern - otherwise a
      // boolean flag immediately before the subcommand (`docker --debug
      // login`) would wrongly swallow `login` as if it were `--debug`'s
      // value.
      const consumesNextAsValue =
        !rawToken.includes("=") &&
        typeof nextToken === "string" &&
        !nextToken.startsWith("#") &&
        !OPTION_TOKEN_REGEX.test(nextToken) &&
        !LOGIN_RELEVANT_TOKENS.has(nextTokenLower as string);
      i += consumesNextAsValue ? 2 : 1;
      continue;
    }
    tokens.push(rawToken.toLowerCase());
    i += 1;
  }

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i];
    if (LOGIN_SUBCOMMAND_TOKENS.has(token)) {
      return true;
    }
    // `gcloud auth login`, `doctl auth login`, etc: "auth" is only a login
    // subcommand when immediately followed by "login"/"signin" - bare
    // "auth" (e.g. `docker auth`) is too generic to assume interactively.
    if (token === "auth" && LOGIN_SUBCOMMAND_TOKENS.has(tokens[i + 1] || "")) {
      return true;
    }
    // `aws sso login`
    if (token === "sso" && tokens[i + 1] === "login") {
      return true;
    }
  }

  return false;
};

export const commandLikelyRequiresInteractiveInput = (
  command: string | undefined,
): boolean => {
  if (typeof command !== "string" || !command.trim()) {
    return false;
  }
  return command
    .split(CHAINED_COMMAND_SEPARATOR_REGEX)
    .some(commandSegmentLikelyRequiresInteractiveInput);
};

export const forwardAbortSignal = (
  parentSignal: AbortSignal | undefined,
  childController: AbortController,
): (() => void) => {
  if (!parentSignal) {
    return () => undefined;
  }

  const forwardAbort = () => childController.abort();
  parentSignal.addEventListener("abort", forwardAbort, { once: true });
  if (parentSignal.aborted) {
    childController.abort();
  }

  return () => parentSignal.removeEventListener("abort", forwardAbort);
};

type CommandExecutionResult = {
  result: AnyRecord;
};

type UseChatConversationControllerArgs = {
  auth: AnyRecord;
  chatSessionId: string | null;
  selectedModel: string;
  selectedAgentId: string;
  workspaceRoot: string | null;
  filesInContext: AnyRecord[];
  terminalContextEnabled: boolean;
  setMessages: Dispatch<SetStateAction<ChatMessagePayload[]>>;
  messagesRef: MutableRefObject<ChatMessagePayload[]>;
  contextStoreRef: MutableRefObject<any>;
  pendingKeepUndoResumeRef: MutableRefObject<PendingKeepUndoResumeState | null>;
  scrollLockRef: MutableRefObject<boolean>;
  currentFile: AnyRecord | null;
  enabledSkillIds?: string[];
  terminalRef?: any;
  onOpenTerminal?: () => void;
  approvalMode: "Default Approvals" | "Bypass Approvals" | "Autopilot (Preview)";
  filterUnseenConfirmations: (confirmations: AnyRecord[]) => AnyRecord[];
  markConfirmationPending: (confirmation: AnyRecord) => string[];
  markResolvedFromKeys: (keys: string[]) => void;
  clearPendingFromKeys: (keys: string[]) => void;
  pendingCommandConfirmationRef: MutableRefObject<boolean>;
  buildQuestionKnowledgeContext: (args: {
    question: string;
    anchorId?: string;
    relatedFiles: string[];
  }) => Array<{ id: string; preview: string }>;
  setComposerValue: Dispatch<SetStateAction<string>>;
  consumeContextEntries?: (entryIds: string[]) => void;
};

type UseChatConversationControllerResult = {
  isGenerating: boolean;
  queuedPrompts: string[];
  activeQueuedPromptIndex: number;
  setQueuedPrompts: Dispatch<SetStateAction<string[]>>;
  setActiveQueuedPromptIndex: Dispatch<SetStateAction<number>>;
  onSendMessage: (
    message: string,
    isRegeneration?: boolean,
    options?: {
      preserveLastMessage?: boolean;
      continuationMessageId?: string;
      toolResults?: ChatToolResult[];
      continuationGeneration?: number;
      continuationGuard?: () => boolean;
      abortSignal?: AbortSignal;
    },
  ) => Promise<void>;
  onStopGeneration: () => void;
  handleQueuedPromptSelect: (index: number) => void;
  handleQueuedPromptRemove: (index: number) => void;
  // Holds 0 when no confirmation flow is active, or the token identifying
  // the currently active flow (see commandConfirmationFlow.ts). Callers
  // should treat any nonzero value as an additional send-blocking signal
  // alongside isGenerating.
  confirmationFlowActiveRef: MutableRefObject<number>;
  // Tokens of confirmation flows that have been invalidated (force-end,
  // session switch) — see invalidateActiveConfirmationFlow in
  // commandConfirmationFlow.ts, which callers should use instead of
  // resetting confirmationFlowActiveRef.current directly.
  invalidatedConfirmationFlowTokensRef: MutableRefObject<Set<number>>;
  // True only while a command confirmed by the active flow is genuinely
  // executing (network request in flight / awaiting terminal output).
  // invalidateActiveConfirmationFlow reads this to decide whether the guard
  // can be released immediately or must wait for that execution to settle.
  confirmationFlowExecutingRef: MutableRefObject<boolean>;
  // Version counter that increments every time
  // confirmationFlowActiveRef.current actually changes. Depend on this
  // (not the ref itself) in any memo/prop that needs to recompute when the
  // guard's value changes, since mutating a ref does not itself schedule a
  // render.
  confirmationFlowVersion: number;
  // Call after invoking invalidateActiveConfirmationFlow (or any other
  // direct mutation of confirmationFlowActiveRef.current) from outside this
  // hook, so confirmationFlowVersion is bumped and dependents re-render.
  notifyConfirmationFlowChanged: () => void;
  // Canonical "is a confirmation flow currently holding the send guard?"
  // value, already correctly derived from confirmationFlowVersion.
  // Consumers (e.g. ChatBot.tsx's composer `disabled` prop) should use this
  // instead of computing their own `Boolean(confirmationFlowActiveRef.current)`
  // — see isConfirmationFlowGuardActive in commandConfirmationFlow.ts for
  // why duplicating that check invites the same staleness bug in a new
  // spot.
  isConfirmationFlowActive: boolean;
};

export const registerActiveRunController = (
  controllers: Map<string, AbortController>,
  assistantMessageId: string,
  controller: AbortController,
): void => {
  const previousController = controllers.get(assistantMessageId);
  if (previousController && previousController !== controller) {
    previousController.abort();
  }
  controllers.set(assistantMessageId, controller);
};

export const releaseActiveRunController = (
  controllers: Map<string, AbortController>,
  assistantMessageId: string,
  controller: AbortController,
): boolean => {
  if (controllers.get(assistantMessageId) === controller) {
    controllers.delete(assistantMessageId);
  }
  return controllers.size > 0;
};

export const abortActiveRunControllers = (
  controllers: Map<string, AbortController>,
): void => {
  controllers.forEach((controller) => controller.abort());
};

const waitForCondition = (
  condition: () => boolean,
  timeout: number,
  interval = 100,
): Promise<boolean> => {
  return new Promise((resolve) => {
    const startTime = Date.now();
    const check = () => {
      if (condition()) {
        resolve(true);
      } else if (Date.now() - startTime >= timeout) {
        resolve(false);
      } else {
        setTimeout(check, interval);
      }
    };
    check();
  });
};

// Throws if the given signal is already aborted. Used to bail out of the
// terminal execution path early (best-effort — the underlying terminal
// command itself keeps running, but the app stops waiting on it) so an
// invalidated confirmation flow's guard can settle promptly instead of
// only once a long timeout elapses.
const throwIfAborted = (abortSignal?: AbortSignal): void => {
  if (abortSignal?.aborted) {
    throw new DOMException("Command execution cancelled", "AbortError");
  }
};

// Races a promise against an abort signal, rejecting as soon as the signal
// fires instead of waiting for the promise to settle on its own. Only
// appropriate when abandoning the promise early has no side effect the
// caller needs to keep guarding against (e.g. nothing has been launched
// yet) — see registerAbortListener for the case where an abort must
// instead trigger real cancellation while still awaiting settlement.
const raceWithAbort = <T = any,>(promise: Promise<T>, abortSignal?: AbortSignal): Promise<T> => {
  if (!abortSignal) {
    return promise;
  }

  throwIfAborted(abortSignal);

  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(new DOMException("Command execution cancelled", "AbortError"));
    abortSignal.addEventListener("abort", onAbort, { once: true });
    promise.then(
      (value) => {
        abortSignal.removeEventListener("abort", onAbort);
        resolve(value);
      },
      (error) => {
        abortSignal.removeEventListener("abort", onAbort);
        reject(error);
      },
    );
  });
};

// Registers a listener that fires onAbort as soon as abortSignal fires (or
// immediately, if it's already aborted), and returns a cleanup function to
// remove that listener once the caller no longer needs it. Unlike
// raceWithAbort, this does not itself resolve/reject anything — it's used
// where an abort needs to trigger a real side effect (e.g. sending a
// terminal interrupt) while the caller keeps awaiting the original promise
// to settle on its own, so the send guard isn't released until whatever
// that abort triggered has actually had a chance to take effect.
const registerAbortListener = (abortSignal: AbortSignal | undefined, onAbort: () => void): (() => void) => {
  if (!abortSignal) {
    return () => undefined;
  }

  if (abortSignal.aborted) {
    onAbort();
    return () => undefined;
  }

  abortSignal.addEventListener("abort", onAbort, { once: true });
  return () => abortSignal.removeEventListener("abort", onAbort);
};

const createMessageId = (prefix: "user" | "assistant" | "system" = "assistant"): string => {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return `${prefix}-${crypto.randomUUID()}`;
  }

  return `${prefix}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
};

const imageSourceToThumbnailDataUrl = async (
  source: string,
  maxEdgePx = ATTACHMENT_PREVIEW_MAX_EDGE_PX,
): Promise<string | null> => {
  if (typeof document === "undefined") {
    return null;
  }

  return await new Promise<string | null>((resolve) => {
    const image = new Image();
    image.decoding = "async";

    image.onload = () => {
      try {
        const naturalWidth = image.naturalWidth || image.width;
        const naturalHeight = image.naturalHeight || image.height;
        if (!naturalWidth || !naturalHeight) {
          resolve(null);
          return;
        }

        const scale = Math.min(1, maxEdgePx / Math.max(naturalWidth, naturalHeight));
        const targetWidth = Math.max(1, Math.round(naturalWidth * scale));
        const targetHeight = Math.max(1, Math.round(naturalHeight * scale));

        const canvas = document.createElement("canvas");
        canvas.width = targetWidth;
        canvas.height = targetHeight;
        const ctx = canvas.getContext("2d");
        if (!ctx) {
          resolve(null);
          return;
        }

        ctx.drawImage(image, 0, 0, targetWidth, targetHeight);
        const thumbnail = canvas.toDataURL("image/jpeg", 0.72);
        resolve(thumbnail);
      } catch {
        resolve(null);
      }
    };

    image.onerror = () => resolve(null);
    image.src = source;
  });
};

const blobUrlToDataUrl = async (blobUrl: string): Promise<string | null> => {
  try {
    const response = await fetch(blobUrl);
    if (!response.ok) {
      return null;
    }

    const blob = await response.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => {
        if (typeof reader.result === "string") {
          resolve(reader.result);
          return;
        }
        reject(new Error("Failed to read blob URL as data URL"));
      };
      reader.onerror = () => reject(reader.error || new Error("Failed to read blob URL"));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
};

const resolveAttachmentPreviewUrl = async (
  file: AnyRecord,
): Promise<string | undefined> => {
  const previewSource = getContextPreviewSource(file);
  if (!previewSource) {
    return undefined;
  }

  if (previewSource.startsWith("data:image/")) {
    if (previewSource.length <= MAX_PERSISTED_ATTACHMENT_PREVIEW_LENGTH) {
      return previewSource;
    }

    const thumbnail = await imageSourceToThumbnailDataUrl(previewSource);
    return thumbnail && thumbnail.length <= MAX_PERSISTED_ATTACHMENT_PREVIEW_LENGTH
      ? thumbnail
      : undefined;
  }

  if (previewSource.startsWith("blob:")) {
    const thumbnail = await imageSourceToThumbnailDataUrl(previewSource);
    if (thumbnail && thumbnail.length <= MAX_PERSISTED_ATTACHMENT_PREVIEW_LENGTH) {
      return thumbnail;
    }

    const dataUrl = await blobUrlToDataUrl(previewSource);
    if (dataUrl && dataUrl.length <= MAX_PERSISTED_ATTACHMENT_PREVIEW_LENGTH) {
      return dataUrl;
    }
    return undefined;
  }

  return previewSource;
};

const getSkippedContextReason = (file: AnyRecord): string | null => {
  if (file.type === "folder") {
    return "Folder entries are not read as text files";
  }
  if (file.type === "image") {
    return "Image entries are not read as text files";
  }
  if (typeof file.path === "string" && file.path.startsWith("release://")) {
    return "Release notes are app documentation, not workspace files";
  }
  if (
    typeof file.path === "string" &&
    file.path.startsWith("blob:") &&
    !(file.fileObject instanceof File) &&
    !(file.handle && typeof file.handle.getFile === "function")
  ) {
    return "Blob URL entries are not read as text files";
  }
  return null;
};

// Exported (alongside registerActiveRunController et al.) purely so it can
// be unit-tested in isolation without rendering the full ChatBot component.
export const executeCommandConfirmation = async ({
  confirmation,
  terminalRef,
  onOpenTerminal,
  abortSignal,
}: {
  confirmation: AnyRecord;
  terminalRef?: any;
  onOpenTerminal?: () => void;
  abortSignal?: AbortSignal;
}): Promise<CommandExecutionResult> => {
  const isTauriMode = isTauri();

  if (isTauriMode) {
    throwIfAborted(abortSignal);

    if (onOpenTerminal && !terminalRef?.current?.isTerminalReady?.()) {
      onOpenTerminal();
    }

    const refAvailable = await raceWithAbort(
      waitForCondition(() => !!terminalRef?.current, TERMINAL_REF_TIMEOUT),
      abortSignal,
    );

    if (!refAvailable) {
      throw new Error("Terminal ref not available after timeout");
    }

    if (!terminalRef?.current) {
      throw new Error("Terminal ref not available");
    }

    if (!terminalRef.current?.isTerminalReady()) {
      const terminalReady = await raceWithAbort(
        waitForCondition(() => terminalRef.current?.isTerminalReady(), TERMINAL_READY_TIMEOUT),
        abortSignal,
      );

      if (!terminalReady) {
        throw new Error("Terminal not ready after timeout");
      }
    }

    throwIfAborted(abortSignal);

    const launchBridge = terminalRef.current;
    if (!launchBridge) {
      throw new Error("Terminal ref not available");
    }

    let taskId: string | undefined;
    let abortRequested = false;
    let interruptRequested = false;
    let interruptPromise: Promise<void> | null = null;
    const interruptLaunchedTask = (): Promise<void> => {
      abortRequested = true;
      const interrupt = launchBridge.interruptCommand;
      if (
        typeof interrupt !== "function" ||
        !taskId
      ) {
        return interruptPromise ?? Promise.resolve();
      }

      if (!interruptRequested) {
        interruptRequested = true;
        interruptPromise = interrupt(taskId).then(
          () => undefined,
          () => undefined,
        );
      }
      return interruptPromise ?? Promise.resolve();
    };
    const removeAbortInterruptListener = registerAbortListener(
      abortSignal,
      interruptLaunchedTask,
    );

    try {
      const terminalExecutionResult =
        await launchBridge.executeInTerminal(confirmation.command, {
          signal: abortSignal,
        });

      const commandMarkerId = terminalExecutionResult?.commandMarkerId;
      taskId = terminalExecutionResult?.taskId;
      if (abortRequested) {
        await interruptLaunchedTask();
      }

      if (!terminalExecutionResult?.success) {
        throwIfAborted(abortSignal);
        throw new Error(
          terminalExecutionResult?.error || "Failed to execute in terminal",
        );
      }

      const waitForCommandOutput = launchBridge.waitForCommandOutput;
      const getOutput = launchBridge.getOutput;
      const toolTimeoutMsRaw =
        typeof confirmation?.toolArgs?.timeout === "number"
          ? Number(confirmation.toolArgs.timeout)
          : NaN;
      const requiresInteractiveInput = commandLikelyRequiresInteractiveInput(
        confirmation?.command,
      );
      // Note: interactive commands intentionally keep the ordinary
      // (bounded) polling interval below rather than widening it to
      // MAX_TERMINAL_OUTPUT_WAIT_MS. The retry loop already gives login
      // commands unlimited effective wait time by re-issuing this wait on
      // every timeout; widening the interval itself would instead make a
      // single wait uninterruptible for up to 10 minutes, since
      // waitForCommandOutput can't be aborted mid-flight - only observed
      // once it returns - which would badly delay user cancellation.
      const waitTimeoutMs = Number.isFinite(toolTimeoutMsRaw)
        ? Math.max(DEFAULT_TERMINAL_OUTPUT_WAIT_MS, Math.min(toolTimeoutMsRaw + 2000, MAX_TERMINAL_OUTPUT_WAIT_MS))
        : DEFAULT_TERMINAL_OUTPUT_WAIT_MS;

      if (typeof commandMarkerId === "number") {
        if (typeof waitForCommandOutput === "function") {
          // The command has already been written to the PTY at this point, so
          // unlike the earlier waits above, abandoning this one early would
          // only stop the JS side from watching it — the underlying process
          // would keep running with nothing left guarding against a new turn
          // overlapping with it. Instead, on abort we (a) send a best-effort
          // terminal interrupt (Ctrl+C) so the command is actually asked to
          // stop, and (b) keep awaiting this same wait — rather than racing
          // it away — so the guard is only released once the command's own
          // output reflects that it actually finished (or this wait's own
          // timeout elapses), not the moment cancellation was requested.
          let polledOutput: AnyRecord = await waitForCommandOutput({
            sinceChunkId: commandMarkerId,
            taskId,
            timeoutMs: waitTimeoutMs,
          });

          if (polledOutput?.superseded === true) {
            throw new Error(
              `Terminal command ${taskId || "unknown"} lost terminal ownership`,
            );
          }

          // Commands like `heroku login`/`gh auth login` legitimately wait on
          // the user finishing an out-of-band step (a browser OAuth flow, a
          // device code, etc.) with no fixed upper bound. Rather than giving
          // up and interrupting the process once a single wait cycle times
          // out, keep re-issuing the wait — i.e. keep listening to the
          // command — for as long as it's still just timing out (not
          // actually done) and nobody has asked to cancel it. The user
          // explicitly killing the task (abortRequested, set by the abort
          // listener above, which also sends Ctrl+C) is the only thing that
          // breaks this loop early.
          while (
            requiresInteractiveInput &&
            !abortRequested &&
            polledOutput?.timedOut === true &&
            polledOutput?.completed !== true
          ) {
            throwIfAborted(abortSignal);
            polledOutput = await waitForCommandOutput({
              sinceChunkId: commandMarkerId,
              taskId,
              timeoutMs: waitTimeoutMs,
            });
            if (polledOutput?.superseded === true) {
              throw new Error(
                `Terminal command ${taskId || "unknown"} lost terminal ownership`,
              );
            }
          }

          if (polledOutput?.timedOut === true && polledOutput?.completed !== true) {
            // A wait timeout is not process completion. Interrupt the task
            // while ownership is still verified, then allow a bounded grace
            // wait for its completion signal. If the process ignores SIGINT
            // or the signal never arrives, fail explicitly instead of keeping
            // the confirmation/session guard active forever.
            await interruptLaunchedTask();
            polledOutput = await waitForCommandOutput({
              sinceChunkId: commandMarkerId,
              taskId,
              timeoutMs: POST_INTERRUPT_COMPLETION_WAIT_MS,
            });
          }

          if (polledOutput?.superseded === true) {
            throw new Error(
              `Terminal command ${taskId || "unknown"} lost terminal ownership`,
            );
          }

          if (polledOutput?.timedOut === true && polledOutput?.completed !== true) {
            if (typeof taskId === "string") {
              launchBridge.markCommandTaskFailed?.(
                taskId,
                "Command did not finish after interruption",
              );
            }
            throw new Error(
              `Terminal command ${taskId || "unknown"} did not finish after interruption`,
            );
          }

          throwIfAborted(abortSignal);

          if (!polledOutput?.output && typeof getOutput === "function") {
            const fallback = getOutput({ sinceChunkId: commandMarkerId });
            return {
              result: {
                ...(typeof taskId === "string" ? { taskId } : {}),
                commandMarkerId,
                ...polledOutput,
                output: fallback.output || polledOutput.output,
              },
            };
          }
          return {
            result: {
              ...(typeof taskId === "string" ? { taskId } : {}),
              commandMarkerId,
              ...(polledOutput || {}),
            },
          };
        }

        if (typeof getOutput === "function") {
          throwIfAborted(abortSignal);
          const snapshot = getOutput({ sinceChunkId: commandMarkerId });
          return {
            result: {
              ...(typeof taskId === "string" ? { taskId } : {}),
              commandMarkerId,
              output: snapshot.output,
              chunkCount: snapshot.chunkCount,
            },
          };
        }
      }

      throwIfAborted(abortSignal);
      return {
        result: {
          output: "Command sent to terminal",
          ...(typeof taskId === "string" ? { taskId } : {}),
          ...(typeof commandMarkerId === "number" ? { commandMarkerId } : {}),
        },
      };
    } finally {
      removeAbortInterruptListener();
    }
  }

  const execRes = await fetch(resolveApiUrl("/api/agent/command-confirmation"), {
    method: "POST",
    headers: { "Content-Type": "application/json", ...agentHeaders() },
    body: JSON.stringify({
      confirmationId: confirmation.confirmationId,
      approved: true,
      toolArgs: confirmation.toolArgs,
    }),
    signal: abortSignal,
  });

  if (!execRes.ok) {
    throw new Error(`HTTP error ${execRes.status}`);
  }

  const execResponse = await execRes.json();
  return {
    result: execResponse.result,
  };
};

export const clampStalePendingMessages = (messages: ChatMessagePayload[]): ChatMessagePayload[] =>
  messages.map((msg) =>
    msg.isLoading || msg.isStreaming
      ? { ...msg, isLoading: false, isStreaming: false, isComplete: true }
      : msg,
  );

const TURN_START_PAUSE_MS = process.env.NODE_ENV === "test" ? 0 : 140;

export const buildPendingMessages = ({
  baseMessages,
  isRegeneration,
  continuationMessageId,
  assistantMessageId,
  preserveLastMessage,
  hasIncomingToolResults,
  normalizedMessage,
  selectedModel,
  contextAttachments,
}: {
  baseMessages: ChatMessagePayload[];
  isRegeneration: boolean;
  continuationMessageId: string | null;
  assistantMessageId: string;
  preserveLastMessage: boolean;
  hasIncomingToolResults: boolean;
  normalizedMessage: string;
  selectedModel: string;
  contextAttachments?: ContextMessageAttachment[];
}): ChatMessagePayload[] => {
  const sanitizedBase = isRegeneration
    ? baseMessages.map((message) =>
        message.id === assistantMessageId && (message.isLoading || message.isStreaming)
          ? { ...message, isLoading: false, isStreaming: false, isComplete: true }
          : message,
      )
    : clampStalePendingMessages(baseMessages);
  return isRegeneration
    ? continuationMessageId
      ? (() => {
          const hasContinuationMessage = sanitizedBase.some(
            (msg: ChatMessagePayload) => msg.id === continuationMessageId,
          );

          if (hasContinuationMessage) {
            return sanitizedBase.map((msg: ChatMessagePayload) =>
              msg.id === continuationMessageId
                ? {
                    ...msg,
                    type: undefined,
                    command: undefined,
                    confirmationMode: undefined,
                    onApprove: undefined,
                    onSkip: undefined,
                    isUserSubmitted: false,
                    isComplete: false,
                    isLoading: true,
                    isStreaming: true,
                    thoughtSteps: [],
                    toolResults: [],
                    timestamp: new Date().toISOString(),
                  }
                : msg,
            );
          }

          return [
            ...(preserveLastMessage ? sanitizedBase : sanitizedBase.slice(0, sanitizedBase.length - 1)),
            {
              id: continuationMessageId,
              message: "",
              modelId: selectedModel,
              isUserSubmitted: false,
              isComplete: false,
              isLoading: true,
            },
          ];
        })()
      : [
          ...(preserveLastMessage
            ? sanitizedBase
            : sanitizedBase.slice(0, sanitizedBase.length - 1)),
          {
            id: assistantMessageId,
            message: "",
            modelId: selectedModel,
            isUserSubmitted: false,
            isComplete: false,
            isLoading: true,
          },
        ]
    : [
        ...sanitizedBase,
        ...(!hasIncomingToolResults
          ? [
              {
                id: createMessageId("user"),
                message: normalizedMessage,
                content: [{ kind: "text" as const, content: normalizedMessage }],
                contextAttachments,
                isUserSubmitted: true,
                isComplete: false,
              },
            ]
          : []),
        {
          id: assistantMessageId,
          message: "",
          content: [],
          modelId: selectedModel,
          isUserSubmitted: false,
          isComplete: false,
          isLoading: true,
        },
      ];
};

export const useChatConversationController = ({
  auth,
  chatSessionId,
  selectedModel,
  selectedAgentId,
  workspaceRoot,
  filesInContext,
  terminalContextEnabled,
  setMessages,
  messagesRef,
  contextStoreRef,
  pendingKeepUndoResumeRef,
  scrollLockRef,
  currentFile,
  enabledSkillIds,
  terminalRef,
  onOpenTerminal,
  approvalMode,
  filterUnseenConfirmations,
  markConfirmationPending,
  markResolvedFromKeys,
  clearPendingFromKeys,
  pendingCommandConfirmationRef,
  buildQuestionKnowledgeContext,
  setComposerValue,
  consumeContextEntries,
}: UseChatConversationControllerArgs): UseChatConversationControllerResult => {
  const [isGenerating, setIsGenerating] = useState(false);
  const sendLifecycleGenerationRef = useRef(0);
  const [queuedPrompts, setQueuedPrompts] = useState<string[]>([]);
  const [activeQueuedPromptIndex, setActiveQueuedPromptIndex] = useState(0);
  const activeRunControllersRef = useRef<Map<string, AbortController>>(new Map());
  // 0 when no confirmation flow is active, or the token identifying
  // whichever flow is currently active — from the moment a command
  // confirmation card is shown until the full chain (approve/skip ->
  // execute -> continuation send) settles. Unlike isGenerating (which drops
  // as soon as the run yields a pending confirmation) this stays nonzero
  // across the entire window, so it can gate new sends even while an
  // approved command is still executing or its continuation hasn't started
  // yet. The token identity also lets a flow detect whether it has been
  // superseded or invalidated before it clears the guard or resumes.
  const confirmationFlowActiveRef = useRef(0);
  // Tokens of confirmation flows invalidated (force-end, session switch)
  // while their command was still executing. See
  // invalidateActiveConfirmationFlow in commandConfirmationFlow.ts.
  const invalidatedConfirmationFlowTokensRef = useRef<Set<number>>(new Set());
  // True only while the active flow's confirmed command is genuinely
  // executing (a request/terminal wait is in flight).
  const confirmationFlowExecutingRef = useRef(false);
  // AbortController scoped to the active flow's command execution, so
  // onStopGeneration (force-end / session switch) can cancel an
  // approved-but-still-running command's network request instead of only
  // suppressing its eventual result.
  const confirmationExecutionControllerRef = useRef<AbortController | null>(null);
  // Pure "something changed" version counter, bumped every time
  // confirmationFlowActiveRef.current actually changes (see
  // notifyConfirmationFlowChanged below). confirmationFlowActiveRef is a
  // plain ref so mutating it does not itself schedule a render; consumers
  // that need to recompute derived UI (e.g. a `disabled` prop) whenever the
  // guard's value changes should depend on this counter instead of reading
  // the ref directly during render.
  const [confirmationFlowVersion, setConfirmationFlowVersion] = useState(0);
  const notifyConfirmationFlowChanged = useCallback(() => {
    setConfirmationFlowVersion((version) => version + 1);
  }, []);
  // Single source of truth for "is a confirmation flow currently holding
  // the send guard?", derived from isConfirmationFlowGuardActive (see
  // commandConfirmationFlow.ts). Depending on confirmationFlowVersion here
  // (rather than reading confirmationFlowActiveRef.current directly at each
  // call site) is what actually makes render paths and effects recompute
  // when the guard changes — every other place in this file/ChatBot.tsx
  // that needs this should consume this value instead of re-deriving its
  // own copy of the same check.
  const isConfirmationFlowActive = useMemo(
    () => isConfirmationFlowGuardActive(confirmationFlowActiveRef),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [confirmationFlowVersion],
  );

  // currentFile / filesInContext change on every file click (auto-add to
  // context). They are only read at send time, so route them through refs —
  // keeping them in onSendMessage's deps recreated the callback on each file
  // switch, which cascaded through onRegenerateResponse into re-rendering
  // every chat message (visible "reload" of the chat panel).
  const filesInContextRef = useRef(filesInContext);
  filesInContextRef.current = filesInContext;
  const currentFileRef = useRef(currentFile);
  currentFileRef.current = currentFile;

  const onSendMessage = useCallback(
    async (
      message: string,
      isRegeneration = false,
      options?: {
        preserveLastMessage?: boolean;
        continuationMessageId?: string;
        toolResults?: ChatToolResult[];
        continuationGeneration?: number;
        continuationGuard?: () => boolean;
        abortSignal?: AbortSignal;
      },
    ) => {
      // Snapshot the latest context state for this send.
      const filesInContext = filesInContextRef.current;
      const currentFile = currentFileRef.current;

      console.group("🚀 onSendMessage Called");
      console.log("📝 Message:", message);
      console.log("🔄 Is Regeneration:", isRegeneration);
      console.log("👤 Auth Status:", auth.isAuthenticated);

      const normalizedMessage = typeof message === "string" ? message.trimEnd() : "";
      const incomingToolResults = Array.isArray(options?.toolResults) ? options.toolResults : [];
      const hasIncomingToolResults = incomingToolResults.length > 0;
      const continuationIsCurrent = () =>
        (options?.continuationGeneration === undefined ||
          options.continuationGeneration === sendLifecycleGenerationRef.current) &&
        (options?.continuationGuard?.() ?? true) &&
        !options?.abortSignal?.aborted;

      if (
        (!normalizedMessage.trim() && !hasIncomingToolResults) ||
        !continuationIsCurrent()
      ) {
        console.groupEnd();
        return;
      }

      if (activeRunControllersRef.current.size > 0 && !isRegeneration) {
        setQueuedPrompts((prev) => [...prev, normalizedMessage]);
        console.log("📬 Prompt queued while generating");
        console.groupEnd();
        return;
      }

      scrollLockRef.current = true;
      clearAllDiffs();

      if (!auth.isAuthenticated) {
        console.warn("⚠️ User not authenticated - showing login message");
        setMessages((prev: ChatMessagePayload[]) => [
          ...prev,
          { message, isUserSubmitted: true, isComplete: true },
          {
            message: "You must be logged in to use the chatbot.",
            isUserSubmitted: false,
            isComplete: false,
          },
        ]);
        console.groupEnd();
        return;
      }

      console.log("✅ User authenticated - proceeding...");

      const preserveLastMessage = options?.preserveLastMessage === true;
      const continuationMessageId =
        typeof options?.continuationMessageId === "string" && options.continuationMessageId.length > 0
          ? options.continuationMessageId
          : null;
      const assistantMessageId = continuationMessageId || createMessageId("assistant");
      const abortController = new AbortController();
      const removeForwardedAbort = forwardAbortSignal(
        options?.abortSignal,
        abortController,
      );
      registerActiveRunController(
        activeRunControllersRef.current,
        assistantMessageId,
        abortController,
      );

      const imageContextFiles =
        !isRegeneration && !hasIncomingToolResults
          ? filesInContext.filter((file) => getContextEntryKind(file) === "image")
          : [];
      const latestImageContext = imageContextFiles[imageContextFiles.length - 1];
      let contextAttachments: ContextMessageAttachment[];
      try {
        contextAttachments = latestImageContext
          ? [
              {
                id: getContextFileId(latestImageContext),
                kind: "image" as const,
                name:
                  typeof latestImageContext.name === "string"
                    ? latestImageContext.name
                    : undefined,
                path:
                  typeof latestImageContext.path === "string"
                    ? latestImageContext.path
                    : undefined,
                previewUrl: await raceWithAbort(
                  resolveAttachmentPreviewUrl(latestImageContext),
                  abortController.signal,
                ),
              },
            ].filter((entry) => entry.id.length > 0)
          : [];
        abortController.signal.throwIfAborted();
        if (!continuationIsCurrent()) {
          abortController.abort();
          throw new DOMException("Continuation invalidated", "AbortError");
        }
      } catch (error) {
        removeForwardedAbort();
        activeRunControllersRef.current.delete(assistantMessageId);
        throw error;
      }
      const consumedContextEntryIds = imageContextFiles.map((file) => getContextFileId(file));

      const shouldStageTurnStart = !isRegeneration && !hasIncomingToolResults;
      let stagedMessages: ChatMessagePayload[] = [];
      setMessages((prev: ChatMessagePayload[]) => {
        const next = buildPendingMessages({
          baseMessages: prev,
          isRegeneration,
          continuationMessageId,
          assistantMessageId,
          preserveLastMessage,
          hasIncomingToolResults,
          normalizedMessage,
          selectedModel,
          contextAttachments: contextAttachments.length > 0 ? contextAttachments : undefined,
        });
        stagedMessages = next;
        return shouldStageTurnStart ? next.slice(0, -1) : next;
      });
      const newMessages =
        stagedMessages.length > 0
          ? stagedMessages
          : buildPendingMessages({
              baseMessages: messagesRef.current,
              isRegeneration,
              continuationMessageId,
              assistantMessageId,
              preserveLastMessage,
              hasIncomingToolResults,
              normalizedMessage,
              selectedModel,
              contextAttachments: contextAttachments.length > 0 ? contextAttachments : undefined,
            });
      if (consumedContextEntryIds.length > 0) {
        consumeContextEntries?.(consumedContextEntryIds);
      }

      console.log("📨 New messages array length:", newMessages.length);

      setIsGenerating(true);

      try {
        if (shouldStageTurnStart) {
          await new Promise<void>((resolve) => {
            window.setTimeout(resolve, TURN_START_PAUSE_MS);
          });
          setMessages((prev: ChatMessagePayload[]) => [
            ...prev,
            newMessages[newMessages.length - 1],
          ]);
          abortController.signal.throwIfAborted();
        }

        const preflight = await runModelProviderPreflight(selectedModel);
        if (!preflight.success) {
          throw new Error("error" in preflight ? preflight.error : "Model preflight failed");
        }

        let workspaceRootPath =
          workspaceRoot || getWorkspaceRoot({ preferDesktopRoot: isTauri() }) || null;

        if (
          workspaceRootPath &&
          !workspaceRootPath.includes("/") &&
          !workspaceRootPath.includes("\\")
        ) {
          if (!window.location.pathname.includes("/workspace/")) {
            workspaceRootPath = null;
          }
        }

        if (
          workspaceRootPath &&
          !workspaceRootPath.includes("/") &&
          !workspaceRootPath.includes("\\")
        ) {
          workspaceRootPath = null;
        }

        console.log("Workspacerootpath", workspaceRootPath);

        if (isTauri() && workspaceRootPath) {
          console.log(
            "🖥️ Using Tauri workspace path from shared workspace state:",
            workspaceRootPath,
          );
        }

        if (!workspaceRootPath) {
          workspaceRootPath = null;
        }

        if (isDevelopment) {
          console.group("📂 Workspace & Files Context");
          console.log("📁 Workspace Root:", workspaceRootPath);
          console.log("🖥️ Is Tauri:", isTauri());
          console.log("📋 User-selected files:", filesInContext.length, "files");
        }

        const filesWithContent = [];

        if (workspaceRoot && (workspaceRoot.startsWith("/workspace/") || isTauri())) {
          if (isDevelopment) {
            console.group("🔍 Reading user-selected files...");
          }

          for (const file of filesInContext) {
            if (isDevelopment) {
              console.group(`📄 Processing: ${file.name}`);
            }

            const skippedReason = getSkippedContextReason(file);
            if (skippedReason) {
              if (isDevelopment) {
                console.log(`ℹ️ Skipping non-text entry in file context: ${skippedReason}`);
              }
              filesWithContent.push({
                name: file.name,
                path: file.path,
                type: file.type,
                content: null,
                skippedReason,
              });
              if (isDevelopment) {
                console.groupEnd();
              }
              continue;
            }

            if (file.content != null) {
              if (isDevelopment) {
                console.log("✅ Already has content");
              }
              filesWithContent.push({
                name: file.name,
                path: file.path,
                content: file.content,
                size: file.content.length,
              });
              if (isDevelopment) {
                console.groupEnd();
              }
              continue;
            }

            if (file.fileObject instanceof File) {
              try {
                filesWithContent.push(await buildContextFilePayload(file.fileObject, file));
              } catch (err: any) {
                console.error("❌ Failed to read selected file:", err);
                filesWithContent.push({
                  name: file.name,
                  path: file.path,
                  content: null,
                  error: err.message,
                });
              }
              console.groupEnd();
              continue;
            }

            if (isDevelopment) {
              console.log("Path:", file.path);
              console.log("Has handle:", !!file.handle);
            }

            if (file.handle && typeof file.handle.getFile === "function") {
              try {
                const fileObj = await file.handle.getFile();
                if (isDevelopment) {
                  console.log("📥 File object retrieved, size:", fileObj.size);
                }

                const contextFile = await buildContextFilePayload(fileObj, file);
                if (isDevelopment) {
                  console.log(
                    contextFile.content != null
                      ? "✅ Content read successfully"
                      : `ℹ️ Skipped inline read: ${contextFile.skippedReason}`,
                  );
                }

                filesWithContent.push(contextFile);
              } catch (err: any) {
                if (isDevelopment) {
                  console.error("❌ Failed to read file:", err);
                }
                filesWithContent.push({
                  name: file.name,
                  path: file.path,
                  content: null,
                  error: err.message,
                });
              }
              if (isDevelopment) {
                console.groupEnd();
              }
              continue;
            }

            if (isTauri()) {
              try {
                const { readTextFile } = await tauriImport("@tauri-apps/api/fs");
                const content = await readTextFile(file.path);
                if (isDevelopment) {
                  console.log("✅ Tauri file read successfully:", content.length, "chars");
                }

                filesWithContent.push({
                  name: file.name,
                  path: file.path,
                  content,
                  size: content.length,
                });
              } catch (err: any) {
                console.error("❌ Failed to read Tauri file:", err);
                filesWithContent.push({
                  name: file.name,
                  path: file.path,
                  content: null,
                  error: err.message,
                });
              }
              if (isDevelopment) {
                console.groupEnd();
              }
              continue;
            }

            if (isDevelopment) {
              console.warn("⚠️ No valid handle for file");
            }
            filesWithContent.push({
              name: file.name,
              path: file.path,
              size: file.size,
              type: file.type,
              content: file.content ?? null,
            });
            if (isDevelopment) {
              console.groupEnd();
            }
          }

          if (isDevelopment) {
            console.log("✅ User-selected files with content:", filesWithContent.length);
            console.groupEnd();
          }
        } else {
          if (isDevelopment) {
            console.log("ℹ️ Not a web/Tauri workspace - using filesInContext as-is");
          }

          for (const file of filesInContext) {
            const skippedReason = getSkippedContextReason(file);
            if (skippedReason) {
              filesWithContent.push({
                name: file.name,
                path: file.path,
                type: file.type,
                content: null,
                skippedReason,
              });
              continue;
            }

            if (file.content != null) {
              filesWithContent.push({
                name: file.name,
                path: file.path,
                content: file.content,
                size: file.size ?? file.content.length,
                type: file.type,
              });
              continue;
            }

            if (file.fileObject instanceof File) {
              try {
                filesWithContent.push(await buildContextFilePayload(file.fileObject, file));
              } catch (err: any) {
                if (isDevelopment) {
                  console.error("❌ Failed to process selected file:", err);
                }
                filesWithContent.push({
                  name: file.name,
                  path: file.path,
                  content: null,
                  error: err.message,
                });
              }
              continue;
            }

            filesWithContent.push({
              name: file.name,
              path: file.path,
              size: file.size,
              type: file.type,
              content: null,
            });
          }
        }

        let workspaceStructureInfo = null;
        if (workspaceRootPath && workspaceRootPath.startsWith("/workspace/")) {
          workspaceStructureInfo = getWorkspaceTree();
          if (workspaceStructureInfo) {
            console.log("📊 Using workspace structure from window.workspaceStructure");
          } else {
            console.log("⚠️ Web workspace but no structure available");
          }
        } else if (isTauri()) {
          workspaceStructureInfo = getWorkspaceTree();
          if (workspaceStructureInfo) {
            console.log("📊 Using workspace structure from window.tauriWorkspaceStructure");
          } else {
            console.log("⚠️ Tauri workspace but no structure available");
          }
        } else {
          console.log("📊 Filesystem workspace: AI will discover structure using tools");
        }
        console.groupEnd();

        console.log("🚀 Starting AI conversation with tool execution...");

        let terminalContext: TerminalContext | undefined;
        if (
          terminalContextEnabled &&
          isTauri() &&
          terminalRef?.current &&
          typeof terminalRef.current.getTerminalContext === "function"
        ) {
          terminalContext = terminalRef.current.getTerminalContext() as TerminalContext;
          if (isDevelopment && terminalContext?.lastCommand) {
            console.log("🖥️ Attached terminal context to chat request");
          }
        }

        console.group("🤖 AI Conversation with Tool Execution");

        const {
          conversationMessages,
          previousWasWaitingForInput,
          isNewQuestion,
        } = initializeConversationSetup({
          initialMessage: normalizedMessage,
          newMessages,
          incomingToolResults,
          contextStore: contextStoreRef.current,
        });

        if (isNewQuestion) {
          console.log("🆕 Detected new question - clarification detection enabled");
        } else if (previousWasWaitingForInput) {
          console.log(
            "📝 User responding to previous clarification - skipping clarification detection",
          );
        }

        if (isDevelopment) {
          console.log("📜 Conversation history:", {
            totalMessages: conversationMessages.length,
            userMessages: conversationMessages.filter((m) => m.role === "user").length,
            assistantMessages: conversationMessages.filter((m) => m.role === "assistant").length,
          });
        }

        const result = await runConversationLoop<ChatMessagePayload>({
          initialMessage: normalizedMessage,
          chatSessionId,
          modelId: selectedModel,
          agentId: selectedAgentId,
          filesInContext: filesWithContent,
          workspaceRoot: workspaceRootPath,
          workspaceStructure: workspaceStructureInfo,
          abortSignal: abortController.signal,
          setMessages,
          conversationMessages,
          previousWasWaitingForInput,
          terminalContext,
          currentFilePath: currentFile?.path,
          buildQuestionKnowledgeContext,
          enabledSkillIds,
          contextStore: contextStoreRef.current,
          completionTracker: new CompletionTracker(),
          onSendMessage,
          newMessages,
          assistantMessageId,
          pendingKeepUndoResumeRef,
          terminalRef,
          onOpenTerminal,
          approvalMode,
          executeCommandConfirmation,
          filterUnseenConfirmations,
          markConfirmationPending,
          markResolvedFromKeys,
          clearPendingFromKeys,
          confirmationFlowActiveRef,
          invalidatedConfirmationFlowTokensRef,
          confirmationFlowExecutingRef,
          confirmationExecutionControllerRef,
          notifyConfirmationFlowChanged,
        });
        const resultData = result as AnyRecord;
        const responseModelId =
          typeof resultData.model === "string" && resultData.model.trim().length > 0
            ? resultData.model.trim()
            : undefined;

        if (resultData.requiresConfirmation) {
          return;
        }

        const hasSuspendedTools =
          Array.isArray(resultData.suspendedTools) && resultData.suspendedTools.length > 0;

        if (
          resultData.requiresQuestionConfirmation ||
          (resultData.waitingForUserInput === true && hasSuspendedTools)
        ) {
          const firstSuspension = hasSuspendedTools ? resultData.suspendedTools[0] || {} : {};
          const suspendPayload =
            firstSuspension.suspendPayload && typeof firstSuspension.suspendPayload === "object"
              ? firstSuspension.suspendPayload
              : {};
          const questionText =
            typeof resultData.response === "string" && resultData.response.trim().length > 0
              ? resultData.response.trim()
              : "Additional input is required to continue.";
          const runValue =
            typeof resultData.questionRunValue === "string" &&
            resultData.questionRunValue.trim().length > 0
              ? resultData.questionRunValue.trim()
              : typeof suspendPayload.runValue === "string" &&
                  suspendPayload.runValue.trim().length > 0
                ? suspendPayload.runValue.trim()
                : typeof suspendPayload.defaultValue === "string" &&
                    suspendPayload.defaultValue.trim().length > 0
                  ? suspendPayload.defaultValue.trim()
                  : "run";
          const skipValue =
            typeof resultData.questionSkipValue === "string" &&
            resultData.questionSkipValue.trim().length > 0
              ? resultData.questionSkipValue.trim()
              : typeof suspendPayload.skipValue === "string" &&
                  suspendPayload.skipValue.trim().length > 0
                ? suspendPayload.skipValue.trim()
                : "skip";

          const confirmationId = `question-confirm-${Date.now()}`;
          const continuationGeneration = sendLifecycleGenerationRef.current;

          setMessages((prev: ChatMessagePayload[]) => {
            const withoutAddressedAssistant = prev.filter(
              (msg: ChatMessagePayload) => msg.id !== assistantMessageId,
            );

            return [
              ...withoutAddressedAssistant,
              {
                id: confirmationId,
                type: "command_confirmation",
                command: questionText,
                confirmationMode: "question",
                onApprove: async () => {
                  await onSendMessage(runValue, true, {
                    continuationMessageId: confirmationId,
                    continuationGeneration,
                  });
                },
                onSkip: () => {
                  void onSendMessage(skipValue, true, {
                    continuationMessageId: confirmationId,
                    continuationGeneration,
                  });
                },
                isUserSubmitted: false,
                isComplete: true,
              },
            ];
          });

          return;
        }

        if (resultData.success) {
          const rawToolResults = Array.isArray(resultData.toolResults)
            ? resultData.toolResults
            : [];
          const existingToolResults = normalizeAndDedupeToolResults(rawToolResults);

          if (isDevelopment && rawToolResults.length !== existingToolResults.length) {
            console.log("🧪 toolResults normalized in success payload", {
              rawCount: rawToolResults.length,
              normalizedCount: existingToolResults.length,
            });
          }

          const rawModelResponse =
            typeof resultData.response === "string" ? resultData.response : "";
          const hasAnyModelText = rawModelResponse.trim().length > 0;
          const isWaitingForInput = resultData.waitingForUserInput === true;
          const streamRecovery =
            resultData.streamRecovery === "timeout-recovered" ||
            resultData.streamRecovery === "partial-recovered"
              ? resultData.streamRecovery
              : undefined;
          const runId =
            typeof resultData.runId === "string" && resultData.runId.trim().length > 0
              ? resultData.runId.trim()
              : undefined;
          const lifecycleState =
            typeof resultData.lifecycleState === "string" && resultData.lifecycleState.trim().length > 0
              ? resultData.lifecycleState.trim()
              : undefined;
          const stopReason =
            typeof resultData.stopReason === "string" && resultData.stopReason.trim().length > 0
              ? resultData.stopReason.trim()
              : undefined;

          console.log("✅ AI conversation complete...............");
          console.log("🎯 isWaitingForInput:", isWaitingForInput);
          console.log("📦 Tool results to preserve:", existingToolResults.length);

          setMessages((prev: ChatMessagePayload[]) =>
            patchAssistantMessage(
              prev,
              {
                modelId: responseModelId || selectedModel,
                ...(hasAnyModelText ? { message: rawModelResponse } : {}),
                isComplete: true,
                isLoading: false,
                isStreaming: false,
                waitingForUserInput: isWaitingForInput,
                isMaxStepsPrompt: resultData.isMaxStepsPrompt === true,
                toolResults: existingToolResults,
                ...(runId ? { runId } : {}),
                ...(lifecycleState ? { lifecycleState } : {}),
                ...(stopReason ? { stopReason } : {}),
                ...(streamRecovery ? { streamRecovery } : {}),
              },
              assistantMessageId,
            ),
          );
        } else {
          throw new Error(resultData.error);
        }
      } catch (error: unknown) {
        const err = error as AnyRecord;
        console.group("❌ Error Caught");
        console.error("Error type:", err.name);
        console.error("Error message:", err.message);

        if (err.name === "AbortError" || err.name === "CanceledError") {
          console.warn("🛑 Request was cancelled by user");
          setMessages((prev: ChatMessagePayload[]) =>
            patchAssistantMessage(
              prev,
              {
                modelId: selectedModel,
                message: "_Response cancelled by user._",
                isComplete: true,
                isLoading: false,
                isStreaming: false,
              },
              assistantMessageId,
            ),
          );
        } else {
          console.error("💥 Unexpected error:", error);

          const rawErrorMessage = String(err?.message || (error as AnyRecord)?.error?.message || "");
          const isQuotaError = /insufficient_quota|exceeded your current quota|quota/i.test(
            rawErrorMessage,
          );
          const errorMessage = isQuotaError
            ? "⚠️ You have reached your API quota. Please check billing/plan limits and try again."
            : `Error: ${err.message || "Failed to generate response"}`;

          setMessages((prev: ChatMessagePayload[]) =>
            patchAssistantMessage(
              prev,
              {
                modelId: selectedModel,
                message: errorMessage,
                isComplete: true,
                isLoading: false,
                isStreaming: false,
              },
              assistantMessageId,
            ),
          );
        }
        console.groupEnd();
      } finally {
        console.log("🏁 Cleaning up...");
        removeForwardedAbort();
        setIsGenerating(
          releaseActiveRunController(
            activeRunControllersRef.current,
            assistantMessageId,
            abortController,
          ),
        );
        console.log("✅ Cleanup complete");
        console.groupEnd();
      }
    },
    [
      approvalMode,
      auth,
      buildQuestionKnowledgeContext,
      chatSessionId,
      clearPendingFromKeys,
      consumeContextEntries,
      enabledSkillIds,
      filterUnseenConfirmations,
      markConfirmationPending,
      markResolvedFromKeys,
      messagesRef,
      onOpenTerminal,
      pendingKeepUndoResumeRef,
      scrollLockRef,
      selectedAgentId,
      selectedModel,
      setMessages,
      terminalContextEnabled,
      terminalRef,
      workspaceRoot,
      contextStoreRef,
    ],
  );

  useEffect(() => {
    if (
      isGenerating ||
      pendingCommandConfirmationRef.current ||
      // Must read the memoized isConfirmationFlowActive (which depends on
      // confirmationFlowVersion) rather than confirmationFlowActiveRef.current
      // directly: this effect's dependency array can only see plain values,
      // and a ref mutation alone would never cause it to rerun once the
      // flow later clears, permanently stranding any queued prompt.
      isConfirmationFlowActive ||
      queuedPrompts.length === 0
    ) {
      return;
    }

    const [nextPrompt, ...remaining] = queuedPrompts;
    setQueuedPrompts(remaining);
    void onSendMessage(nextPrompt, false);
  }, [isConfirmationFlowActive, isGenerating, onSendMessage, queuedPrompts]);

  useEffect(() => {
    if (queuedPrompts.length === 0) {
      setActiveQueuedPromptIndex(0);
      return;
    }

    setActiveQueuedPromptIndex((prev) =>
      Math.min(prev, Math.max(0, queuedPrompts.length - 1)),
    );
  }, [queuedPrompts]);

  const onStopGeneration = useCallback(() => {
    sendLifecycleGenerationRef.current += 1;
    abortActiveRunControllers(activeRunControllersRef.current);
    // Also cancel any command a confirmation flow is currently executing —
    // otherwise it would keep running (and eventually resolve/continue)
    // even though the user just asked to stop everything.
    confirmationExecutionControllerRef.current?.abort();
    // A keep/undo suspension may have been recorded just before the stop
    // landed (conversationRunner checks abortSignal before writing this,
    // but there's an unavoidable gap between "abort requested" and "abort
    // observed"). Clearing it here closes that window: the waiter in
    // keepUndoResume.ts becomes a no-op once this ref is null, so a
    // pending keep/undo continuation can never resume into a stopped or
    // switched-away session.
    pendingKeepUndoResumeRef.current = null;
  }, [pendingKeepUndoResumeRef]);

  const handleQueuedPromptSelect = useCallback((index: number) => {
    const selectedPrompt = queuedPrompts[index];
    if (!selectedPrompt) {
      return;
    }

    setComposerValue(selectedPrompt);
    setQueuedPrompts((prev) => prev.filter((_, idx) => idx !== index));
  }, [queuedPrompts, setComposerValue]);

  const handleQueuedPromptRemove = useCallback((index: number) => {
    setQueuedPrompts((prev) => prev.filter((_, idx) => idx !== index));
  }, []);

  return {
    isGenerating,
    queuedPrompts,
    activeQueuedPromptIndex,
    setQueuedPrompts,
    setActiveQueuedPromptIndex,
    onSendMessage,
    onStopGeneration,
    handleQueuedPromptSelect,
    handleQueuedPromptRemove,
    confirmationFlowActiveRef,
    invalidatedConfirmationFlowTokensRef,
    confirmationFlowExecutingRef,
    confirmationFlowVersion,
    notifyConfirmationFlowChanged,
    isConfirmationFlowActive,
  };
};
