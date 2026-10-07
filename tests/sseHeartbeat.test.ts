import { startSseHeartbeat } from "../src/agent/chat/sseHeartbeat";

describe("ACP stream heartbeat", () => {
  beforeEach(() => jest.useFakeTimers());
  afterEach(() => jest.useRealTimers());

  it("keeps a quiet turn connected without producing a command result", () => {
    const response = { destroyed: false, write: jest.fn() };
    const stop = startSseHeartbeat(response);
    jest.advanceTimersByTime(180000);
    expect(response.write).toHaveBeenCalledTimes(12);
    expect(response.write).toHaveBeenLastCalledWith(": heartbeat\n\n");
    stop();
    jest.advanceTimersByTime(180000);
    expect(response.write).toHaveBeenCalledTimes(12);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("does not write into a destroyed response", () => {
    const response = { destroyed: true, write: jest.fn() };
    const stop = startSseHeartbeat(response);
    jest.advanceTimersByTime(15000);
    expect(response.write).not.toHaveBeenCalled();
    stop();
  });
});
