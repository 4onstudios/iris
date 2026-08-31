import {
  abortActiveRunControllers,
  registerActiveRunController,
  releaseActiveRunController,
} from "../src/containers/chat/useChatConversationController";

describe("chat conversation active runs", () => {
  it("keeps the chat active until every assistant run is released", () => {
    const controllers = new Map<string, AbortController>();
    const olderRun = new AbortController();
    const newerRun = new AbortController();

    registerActiveRunController(controllers, "assistant-1", olderRun);
    registerActiveRunController(controllers, "assistant-2", newerRun);

    expect(releaseActiveRunController(controllers, "assistant-1", olderRun)).toBe(true);
    expect(controllers.get("assistant-2")).toBe(newerRun);
    expect(releaseActiveRunController(controllers, "assistant-2", newerRun)).toBe(false);
  });

  it("does not let stale cleanup remove a replacement run for the same assistant", () => {
    const controllers = new Map<string, AbortController>();
    const previousRun = new AbortController();
    const replacementRun = new AbortController();

    registerActiveRunController(controllers, "assistant-1", previousRun);
    registerActiveRunController(controllers, "assistant-1", replacementRun);

    expect(previousRun.signal.aborted).toBe(true);
    expect(releaseActiveRunController(controllers, "assistant-1", previousRun)).toBe(true);
    expect(controllers.get("assistant-1")).toBe(replacementRun);
  });

  it("aborts every active assistant run without clearing their tracking", () => {
    const controllers = new Map<string, AbortController>();
    const olderRun = new AbortController();
    const newerRun = new AbortController();

    registerActiveRunController(controllers, "assistant-1", olderRun);
    registerActiveRunController(controllers, "assistant-2", newerRun);
    abortActiveRunControllers(controllers);

    expect(olderRun.signal.aborted).toBe(true);
    expect(newerRun.signal.aborted).toBe(true);
    expect(controllers.size).toBe(2);
  });
});
