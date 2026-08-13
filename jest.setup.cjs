// Mastra 1.57+ probes fetch via Function.prototype.toString to detect the
// Node built-in. JSDOM wraps globalThis.fetch in a way that fails this check;
// replace it with a plain delegating function so the probe doesn't throw.
globalThis.IS_REACT_ACT_ENVIRONMENT = true;

(function ensureFetchIsPlainFunction() {
  const original = globalThis.fetch;
  if (typeof original === "function") {
    try {
      Function.prototype.toString.call(original);
      return;
    } catch {
      // falls through — replace the broken wrapper
    }
  }
  globalThis.fetch = async function fetch(input, init) {
    if (typeof original === "function") return original(input, init);
    throw new Error("fetch is not available in the test environment");
  };
})();
