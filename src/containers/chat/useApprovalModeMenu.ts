import { useCallback, useEffect, useMemo, useRef, useState } from "react";

export type ApprovalMode =
  | "Default Approvals"
  | "Bypass Approvals"
  | "Autopilot (Preview)";

type ActiveAlwaysAllowConfirmation = {
  command: string;
  onAlwaysAllow: () => Promise<void> | void;
};

type UseApprovalModeMenuOptions = {
  isTauriMode: boolean;
  activeAlwaysAllowConfirmation: ActiveAlwaysAllowConfirmation | null;
};

const APPROVAL_MODES = [
  "Default Approvals",
  "Bypass Approvals",
  "Autopilot (Preview)",
] as const satisfies readonly ApprovalMode[];

export const APPROVAL_ALWAYS_ALLOW_KEY = "__always_allow_current_command__";

export function useApprovalModeMenu({
  isTauriMode,
  activeAlwaysAllowConfirmation,
}: UseApprovalModeMenuOptions) {
  const [approvalMode, setApprovalMode] = useState<ApprovalMode>("Default Approvals");
  const [isApprovalMenuOpen, setIsApprovalMenuOpen] = useState(false);

  const approvalMenuRef = useRef<HTMLDivElement | null>(null);
  const approvalMenuButtonRef = useRef<HTMLButtonElement | null>(null);
  const approvalOptionRefs = useRef<Record<string, HTMLButtonElement | null>>({});
  const approvalMenuIdsRef = useRef({
    buttonId: `approval-mode-button-${Math.random().toString(36).slice(2, 10)}`,
    menuId: `approval-mode-menu-${Math.random().toString(36).slice(2, 10)}`,
  });

  const visibleApprovalModes: ReadonlyArray<ApprovalMode> = useMemo(
    () => (isTauriMode ? ["Default Approvals"] : APPROVAL_MODES),
    [isTauriMode],
  );

  const closeApprovalMenu = useCallback((restoreFocus = false) => {
    setIsApprovalMenuOpen(false);
    if (restoreFocus) {
      window.setTimeout(() => approvalMenuButtonRef.current?.focus(), 0);
    }
  }, []);

  useEffect(() => {
    const handleOutsideClick = (event: MouseEvent) => {
      const target = event.target;
      if (
        approvalMenuRef.current &&
        target instanceof Node &&
        !approvalMenuRef.current.contains(target)
      ) {
        closeApprovalMenu();
      }
    };

    document.addEventListener("mousedown", handleOutsideClick);
    return () => document.removeEventListener("mousedown", handleOutsideClick);
  }, [closeApprovalMenu]);

  useEffect(() => {
    if (!isApprovalMenuOpen) {
      return undefined;
    }

    const handleEscape = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        closeApprovalMenu(true);
      }
    };

    document.addEventListener("keydown", handleEscape);
    return () => document.removeEventListener("keydown", handleEscape);
  }, [closeApprovalMenu, isApprovalMenuOpen]);

  useEffect(() => {
    if (!isApprovalMenuOpen) {
      return;
    }

    const selectedOption = approvalOptionRefs.current[approvalMode];
    if (selectedOption) {
      window.setTimeout(() => selectedOption.focus(), 0);
    }
  }, [approvalMode, isApprovalMenuOpen]);

  const handleApprovalModeChange = useCallback(
    (nextMode: ApprovalMode) => {
      setApprovalMode(nextMode);
      closeApprovalMenu(true);
    },
    [closeApprovalMenu],
  );

  const handleApprovalMenuAlwaysAllow = useCallback(async () => {
    if (!activeAlwaysAllowConfirmation) {
      return;
    }

    closeApprovalMenu(false);
    await activeAlwaysAllowConfirmation.onAlwaysAllow();
  }, [activeAlwaysAllowConfirmation, closeApprovalMenu]);

  const moveApprovalModeFocus = useCallback(
    (direction: 1 | -1) => {
      const currentIndex = visibleApprovalModes.indexOf(approvalMode);
      const nextIndex =
        currentIndex >= 0
          ? (currentIndex + direction + visibleApprovalModes.length) % visibleApprovalModes.length
          : 0;
      const nextMode = visibleApprovalModes[nextIndex];
      setApprovalMode(nextMode);
      approvalOptionRefs.current[nextMode]?.focus();
    },
    [approvalMode, visibleApprovalModes],
  );

  const handleApprovalOptionKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>, mode: ApprovalMode) => {
      if (event.key === "ArrowDown" || event.key === "ArrowRight") {
        event.preventDefault();
        moveApprovalModeFocus(1);
        return;
      }

      if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        event.preventDefault();
        moveApprovalModeFocus(-1);
        return;
      }

      if (event.key === "Home") {
        event.preventDefault();
        setApprovalMode(visibleApprovalModes[0]);
        approvalOptionRefs.current[visibleApprovalModes[0]]?.focus();
        return;
      }

      if (event.key === "End") {
        event.preventDefault();
        const lastMode = visibleApprovalModes[visibleApprovalModes.length - 1];
        setApprovalMode(lastMode);
        approvalOptionRefs.current[lastMode]?.focus();
        return;
      }

      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        handleApprovalModeChange(mode);
        return;
      }

      if (
        activeAlwaysAllowConfirmation &&
        (event.key === "ArrowDown" || event.key === "ArrowRight") &&
        mode === visibleApprovalModes[visibleApprovalModes.length - 1]
      ) {
        event.preventDefault();
        approvalOptionRefs.current[APPROVAL_ALWAYS_ALLOW_KEY]?.focus();
      }
    },
    [
      activeAlwaysAllowConfirmation,
      handleApprovalModeChange,
      moveApprovalModeFocus,
      visibleApprovalModes,
    ],
  );

  const handleApprovalAlwaysAllowKeyDown = useCallback(
    (event: React.KeyboardEvent<HTMLButtonElement>) => {
      if (event.key === "ArrowUp" || event.key === "ArrowLeft") {
        event.preventDefault();
        approvalOptionRefs.current[approvalMode]?.focus();
        return;
      }

      if (event.key === "Home") {
        event.preventDefault();
        setApprovalMode(visibleApprovalModes[0]);
        approvalOptionRefs.current[visibleApprovalModes[0]]?.focus();
        return;
      }

      if (event.key === " " || event.key === "Enter") {
        event.preventDefault();
        void handleApprovalMenuAlwaysAllow();
      }
    },
    [approvalMode, handleApprovalMenuAlwaysAllow, visibleApprovalModes],
  );

  return {
    approvalMode,
    isApprovalMenuOpen,
    setIsApprovalMenuOpen,
    approvalMenuRef,
    approvalMenuButtonRef,
    approvalOptionRefs,
    approvalMenuIdsRef,
    visibleApprovalModes,
    handleApprovalModeChange,
    handleApprovalMenuAlwaysAllow,
    handleApprovalOptionKeyDown,
    handleApprovalAlwaysAllowKeyDown,
    approvalAlwaysAllowKey: APPROVAL_ALWAYS_ALLOW_KEY,
  };
}
