// Runtime fallback for older Node versions used by some local terminals.
// Safe no-op on modern Node where these methods already exist.
(function applyArrayPolyfills() {
  if (typeof Array.prototype.toSorted !== "function") {
    Object.defineProperty(Array.prototype, "toSorted", {
      value(compareFn) {
        return Array.from(this).sort(compareFn);
      },
      configurable: true,
      writable: true,
    });
  }

  if (typeof Array.prototype.toReversed !== "function") {
    Object.defineProperty(Array.prototype, "toReversed", {
      value() {
        return Array.from(this).reverse();
      },
      configurable: true,
      writable: true,
    });
  }

  if (typeof Array.prototype.toSpliced !== "function") {
    Object.defineProperty(Array.prototype, "toSpliced", {
      value(start, deleteCount, ...items) {
        const clone = Array.from(this);
        clone.splice(start, deleteCount, ...items);
        return clone;
      },
      configurable: true,
      writable: true,
    });
  }

  if (typeof Array.prototype.with !== "function") {
    Object.defineProperty(Array.prototype, "with", {
      value(index, value) {
        const clone = Array.from(this);
        const normalized = index < 0 ? clone.length + index : index;
        if (normalized < 0 || normalized >= clone.length) {
          throw new RangeError("Invalid index");
        }
        clone[normalized] = value;
        return clone;
      },
      configurable: true,
      writable: true,
    });
  }
})();
