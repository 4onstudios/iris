import { CompletionTracker } from "../src/agent/utils/contextStore";

describe("CompletionTracker", () => {
  it("forces completion after the configured iteration limit", () => {
    const tracker = new CompletionTracker(2);

    tracker.incrementIteration();
    expect(tracker.shouldForceCompletion()).toEqual({ shouldForce: false });

    tracker.incrementIteration();
    expect(tracker.shouldForceCompletion()).toEqual({
      shouldForce: true,
      reason: "max_iterations_reached",
      message:
        "Maximum of 2 iterations reached. Stopping to prevent an unbounded tool loop.",
    });
  });
});
