/**
 * @jest-environment node
 */
import { createServer } from "node:http";
import { startSseHeartbeat } from "../src/agent/chat/sseHeartbeat";
import { consumeAgentChatSse } from "../src/containers/utils/chatSseStream";

it("keeps a real quiet HTTP stream alive across its read-timeout boundary", async () => {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/event-stream" });
    response.flushHeaders();
    const stop = startSseHeartbeat(response, 20);
    const done = setTimeout(() => {
      stop();
      response.end("event: done\ndata: {\"success\":true,\"response\":\"Command finished\"}\n\n");
    }, 350);
    response.on("close", () => {
      stop();
      clearTimeout(done);
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("HTTP listener address unavailable");
    const response = await fetch(`http://127.0.0.1:${address.port}`);
    const startedAt = Date.now();
    const result = await consumeAgentChatSse(response, {}, { readTimeoutMs: 100 });
    expect(result).toMatchObject({ success: true, response: "Command finished" });
    expect(Date.now() - startedAt).toBeGreaterThan(200);
  } finally {
    await new Promise<void>((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
  }
});
