import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { usePendingConfirmationRegistry } from "../src/containers/chat/usePendingConfirmationRegistry";

type Registry = ReturnType<typeof usePendingConfirmationRegistry>;

const renderRegistry = (): { registry: () => Registry; cleanup: () => void } => {
  const container = document.createElement("div");
  document.body.appendChild(container);

  let latest: Registry | null = null;

  const Harness = () => {
    latest = usePendingConfirmationRegistry();
    return null;
  };

  const root = createRoot(container);
  act(() => {
    root.render(<Harness />);
  });

  return {
    registry: () => {
      if (!latest) {
        throw new Error("registry not initialized");
      }
      return latest;
    },
    cleanup: () => {
      act(() => {
        root.unmount();
      });
      container.remove();
    },
  };
};

describe("usePendingConfirmationRegistry", () => {
  it("filters duplicate confirmations while pending", () => {
    const { registry, cleanup } = renderRegistry();
    try {
      const confirmation = {
        confirmationId: "conf-1",
        command: "git commit -m \"feat: something\"",
        toolName: "executeCommand",
      };

      expect(registry().filterUnseen([confirmation])).toHaveLength(1);

      registry().markPending(confirmation);

      // Same confirmation delivered twice (stream + final payload) is deduped
      expect(registry().filterUnseen([confirmation])).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it("filters re-delivery of the same resolved confirmationId", () => {
    const { registry, cleanup } = renderRegistry();
    try {
      const confirmation = {
        confirmationId: "conf-1",
        command: "git commit -m \"feat: something\"",
        toolName: "executeCommand",
      };

      const keys = registry().markPending(confirmation);
      registry().markResolvedFromKeys(keys);

      expect(registry().filterUnseen([confirmation])).toHaveLength(0);
    } finally {
      cleanup();
    }
  });

  it("prompts again for the same command text with a new confirmationId", () => {
    const { registry, cleanup } = renderRegistry();
    try {
      const first = {
        confirmationId: "conf-1",
        command: "git commit -m \"feat(webhooks): Add test webhook management\"",
        toolName: "executeCommand",
      };

      const keys = registry().markPending(first);
      registry().markResolvedFromKeys(keys);

      // A brand-new confirmation for the same command line must NOT be
      // swallowed by resolved history — regression: the agent could never
      // prompt to execute the same command twice in one session.
      const second = { ...first, confirmationId: "conf-2" };
      expect(registry().filterUnseen([second])).toHaveLength(1);
    } finally {
      cleanup();
    }
  });
});
