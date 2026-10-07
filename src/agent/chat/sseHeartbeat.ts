export const startSseHeartbeat = (
  response: { destroyed: boolean; write: (chunk: string) => unknown },
  intervalMs = 15000,
): (() => void) => {
  const timer = setInterval(() => {
    if (!response.destroyed) {
      response.write(": heartbeat\n\n");
    }
  }, intervalMs);
  return () => clearInterval(timer);
};
