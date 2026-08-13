describe("session recency bucketing", () => {
  const originalTz = process.env.TZ;

  afterEach(() => {
    process.env.TZ = originalTz;
    jest.resetModules();
  });

  it("keeps spring-forward previous-day sessions in 'yesterday'", () => {
    process.env.TZ = "America/Los_Angeles";

    jest.isolateModules(() => {
      // eslint-disable-next-line @typescript-eslint/no-var-requires
      const { getSessionRecencyBucket } = require("../src/containers/chat/sessionRecency");

      // DST starts on 2026-03-08 in America/Los_Angeles.
      // These two local times are one calendar day apart but only 23 hours apart.
      const now = new Date("2026-03-09T00:30:00-07:00").getTime();
      const previousDay = new Date("2026-03-08T00:30:00-08:00").getTime();

      expect(now - previousDay).toBe(23 * 60 * 60 * 1000);
      expect(getSessionRecencyBucket(previousDay, now)).toBe("yesterday");
    });
  });
});
