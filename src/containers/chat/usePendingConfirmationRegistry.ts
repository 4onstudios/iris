import { useCallback, useRef } from "react";
import type { AnyRecord } from "./core";

const normalizeConfirmationCommand = (confirmation: AnyRecord): string => {
  const rawCommand =
    typeof confirmation?.command === "string" ? confirmation.command : "";
  return rawCommand.trim().replace(/\s+/g, " ").toLowerCase();
};

const getConfirmationDedupeKeys = (confirmation: AnyRecord): string[] => {
  const keys: string[] = [];

  const confirmationId =
    typeof confirmation?.confirmationId === "string"
      ? confirmation.confirmationId.trim()
      : "";
  if (confirmationId.length > 0) {
    keys.push(`id:${confirmationId}`);
  }

  const normalizedCommand = normalizeConfirmationCommand(confirmation);
  if (normalizedCommand.length > 0) {
    keys.push(`command:${normalizedCommand}`);
  }

  const command =
    typeof confirmation?.command === "string" ? confirmation.command.trim() : "";

  const action = typeof confirmation?.action === "string" ? confirmation.action.trim() : "";
  const target = typeof confirmation?.target === "string" ? confirmation.target.trim() : "";
  const toolName =
    typeof confirmation?.toolName === "string" ? confirmation.toolName.trim() : "";
  const argsJson =
    confirmation?.toolArgs && typeof confirmation.toolArgs === "object"
      ? JSON.stringify(confirmation.toolArgs)
      : "";

  if (command.length > 0) {
    keys.push(`cmd:${command}|action:${action}|target:${target}|tool:${toolName}|args:${argsJson}`);
  }

  return Array.from(new Set(keys));
};

export function usePendingConfirmationRegistry() {
  const pendingConfirmationKeysRef = useRef<Set<string>>(new Set());
  const resolvedConfirmationKeysRef = useRef<Set<string>>(new Set());

  const isAlreadySeen = useCallback((confirmation: AnyRecord): boolean => {
    const keys = getConfirmationDedupeKeys(confirmation);
    if (keys.length === 0) {
      return false;
    }

    return keys.some((key) => {
      // Any key type dedupes against currently-pending confirmations. This
      // catches the same confirmation arriving twice (e.g. via SSE stream
      // and the final result payload) before the user resolves it.
      if (pendingConfirmationKeysRef.current.has(key)) {
        return true;
      }

      // Only unique confirmationId keys dedupe against resolved history.
      // Command-text keys must NOT be checked against resolved history:
      // doing so permanently blocked the agent from ever prompting to run
      // the same command line again later in the session.
      if (key.startsWith("id:") && resolvedConfirmationKeysRef.current.has(key)) {
        return true;
      }

      return false;
    });
  }, []);

  const filterUnseen = useCallback((confirmations: AnyRecord[]): AnyRecord[] => {
    if (!Array.isArray(confirmations) || confirmations.length === 0) {
      return [];
    }

    return confirmations.filter((confirmation) => !isAlreadySeen(confirmation));
  }, [isAlreadySeen]);

  const markPending = useCallback((confirmation: AnyRecord): string[] => {
    const keys = getConfirmationDedupeKeys(confirmation);
    keys.forEach((key) => pendingConfirmationKeysRef.current.add(key));
    return keys;
  }, []);

  const markResolvedFromKeys = useCallback((keys: string[]) => {
    keys.forEach((key) => {
      pendingConfirmationKeysRef.current.delete(key);
      // Only retain unique confirmationId keys in resolved history so a
      // repeat of the same command text can prompt again later.
      if (key.startsWith("id:")) {
        resolvedConfirmationKeysRef.current.add(key);
      }
    });
  }, []);

  const markResolved = useCallback((confirmation: AnyRecord) => {
    const keys = getConfirmationDedupeKeys(confirmation);
    markResolvedFromKeys(keys);
    return keys;
  }, [markResolvedFromKeys]);

  const clearPendingFromKeys = useCallback((keys: string[]) => {
    keys.forEach((key) => pendingConfirmationKeysRef.current.delete(key));
  }, []);

  return {
    filterUnseen,
    markPending,
    markResolved,
    markResolvedFromKeys,
    clearPendingFromKeys,
    getConfirmationDedupeKeys,
  };
}
