export class IrisClient {
  static spawn = jest.fn(async () => ({
    client: {
      openSession: jest.fn(async () => "mock-acp-session"),
      prompt: jest.fn(async () => ({ stopReason: "end_turn" })),
      cancel: jest.fn(async () => undefined),
      close: jest.fn(async () => undefined),
    },
    process: { pid: 12345 },
  }));
}
