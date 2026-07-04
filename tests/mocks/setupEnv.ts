// Ensure React loads its development build during tests so that `act()` works.
// This file is referenced by jest.setupFiles in package.json.
process.env.NODE_ENV = "test";

// Mastra transitively imports eventsource-parser stream helpers that expect
// Web Streams globals in the test runtime.
try {
	const webStreams = require("node:stream/web") as {
		TransformStream?: typeof globalThis.TransformStream;
		ReadableStream?: typeof globalThis.ReadableStream;
		WritableStream?: typeof globalThis.WritableStream;
	};

	if (typeof globalThis.TransformStream === "undefined" && webStreams.TransformStream) {
		(globalThis as typeof globalThis & { TransformStream: typeof webStreams.TransformStream }).TransformStream =
			webStreams.TransformStream;
	}

	if (typeof globalThis.ReadableStream === "undefined" && webStreams.ReadableStream) {
		(globalThis as typeof globalThis & { ReadableStream: typeof webStreams.ReadableStream }).ReadableStream =
			webStreams.ReadableStream;
	}

	if (typeof globalThis.WritableStream === "undefined" && webStreams.WritableStream) {
		(globalThis as typeof globalThis & { WritableStream: typeof webStreams.WritableStream }).WritableStream =
			webStreams.WritableStream;
	}
} catch {
	// Ignore when the runtime does not expose node:stream/web.
}
