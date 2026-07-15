// Ensure React loads its development build during tests so that act() works.
// This file is referenced by jest.setupFiles in package.json.
process.env.NODE_ENV = "test";

// Express dependencies can require encoding globals even under jsdom.
try {
  const util = require("node:util");

  if (typeof globalThis.TextEncoder === "undefined" && util.TextEncoder) {
    globalThis.TextEncoder = util.TextEncoder;
  }

  if (typeof globalThis.TextDecoder === "undefined" && util.TextDecoder) {
    globalThis.TextDecoder = util.TextDecoder;
  }
} catch {
  // Ignore when the runtime does not expose node:util.
}

// Mastra transitively imports eventsource-parser stream helpers that expect
// Web Streams globals in the test runtime.
try {
  const webStreams = require("node:stream/web");

  if (
    typeof globalThis.TransformStream === "undefined" &&
    webStreams.TransformStream
  ) {
    globalThis.TransformStream = webStreams.TransformStream;
  }

  if (
    typeof globalThis.ReadableStream === "undefined" &&
    webStreams.ReadableStream
  ) {
    globalThis.ReadableStream = webStreams.ReadableStream;
  }

  if (
    typeof globalThis.WritableStream === "undefined" &&
    webStreams.WritableStream
  ) {
    globalThis.WritableStream = webStreams.WritableStream;
  }
} catch {
  // Ignore when the runtime does not expose node:stream/web.
}

// assistant-ui transitively touches Fetch API globals at module-evaluation time.
// Provide minimal runtime shims so tests can import chat components safely.
if (typeof globalThis.Headers === "undefined") {
  class HeadersShim {
    constructor(init) {
      this.map = new Map();

      if (init && typeof init === "object") {
        for (const [key, value] of Object.entries(init)) {
          this.map.set(String(key).toLowerCase(), String(value));
        }
      }
    }

    get(name) {
      return this.map.get(String(name).toLowerCase()) ?? null;
    }

    set(name, value) {
      this.map.set(String(name).toLowerCase(), String(value));
    }
  }

  globalThis.Headers = HeadersShim;
}

if (typeof globalThis.Response === "undefined") {
  class ResponseShim {
    constructor(body, init) {
      this.status = init?.status ?? 200;
      this.ok = this.status >= 200 && this.status < 300;
      this.headers = new Headers(init?.headers);
      this.bodyValue = body;
    }

    async json() {
      return this.bodyValue;
    }

    async text() {
      if (typeof this.bodyValue === "string") {
        return this.bodyValue;
      }
      return JSON.stringify(this.bodyValue ?? "");
    }
  }

  globalThis.Response = ResponseShim;
}

if (typeof globalThis.Request === "undefined") {
  class RequestShim {
    constructor(input) {
      this.url = input;
    }
  }

  globalThis.Request = RequestShim;
}
