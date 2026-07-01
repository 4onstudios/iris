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

    return keys.some(
      (key) =>
        resolvedConfirmationKeysRef.current.has(key) ||
        pendingConfirmationKeysRef.current.has(key),
    );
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
      resolvedConfirmationKeysRef.current.add(key);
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
