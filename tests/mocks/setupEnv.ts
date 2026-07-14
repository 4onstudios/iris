// Ensure React loads its development build during tests so that `act()` works.
// This file is referenced by jest.setupFiles in package.json.
process.env.NODE_ENV = "test";

// Express dependencies can require encoding globals even under jsdom.
try {
	const util = require("node:util") as {
		TextEncoder?: typeof globalThis.TextEncoder;
		TextDecoder?: typeof globalThis.TextDecoder;
	};

	if (typeof globalThis.TextEncoder === "undefined" && util.TextEncoder) {
		(globalThis as typeof globalThis & { TextEncoder: typeof util.TextEncoder }).TextEncoder =
			util.TextEncoder;
	}

	if (typeof globalThis.TextDecoder === "undefined" && util.TextDecoder) {
		(globalThis as typeof globalThis & { TextDecoder: typeof util.TextDecoder }).TextDecoder =
			util.TextDecoder;
	}
} catch {
	// Ignore when the runtime does not expose node:util.
}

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

// assistant-ui transitively touches Fetch API globals at module-evaluation time.
// Provide minimal runtime shims so tests can import chat components safely.
if (typeof globalThis.Headers === "undefined") {
	class HeadersShim {
		private readonly map = new Map<string, string>();

		constructor(init?: Record<string, string>) {
			if (init && typeof init === "object") {
				for (const [key, value] of Object.entries(init)) {
					this.map.set(String(key).toLowerCase(), String(value));
				}
			}
		}

		get(name: string): string | null {
			return this.map.get(String(name).toLowerCase()) ?? null;
		}

		set(name: string, value: string): void {
			this.map.set(String(name).toLowerCase(), String(value));
		}
	}

	(globalThis as any).Headers = HeadersShim;
}

if (typeof globalThis.Response === "undefined") {
	class ResponseShim {
		readonly ok: boolean;
		readonly status: number;
		readonly headers: Headers;
		private readonly bodyValue: unknown;

		constructor(body?: unknown, init?: { status?: number; headers?: Record<string, string> }) {
			this.status = init?.status ?? 200;
			this.ok = this.status >= 200 && this.status < 300;
			this.headers = new Headers(init?.headers);
			this.bodyValue = body;
		}

		async json(): Promise<unknown> {
			return this.bodyValue;
		}

		async text(): Promise<string> {
			if (typeof this.bodyValue === "string") {
				return this.bodyValue;
			}
			return JSON.stringify(this.bodyValue ?? "");
		}
	}

	(globalThis as any).Response = ResponseShim;
}

if (typeof globalThis.Request === "undefined") {
	class RequestShim {
		readonly url: string;

		constructor(input: string) {
			this.url = input;
		}
	}

	(globalThis as any).Request = RequestShim;
}
