export interface BackoffPollerOptions {
  /** Delay between successful polls. */
  intervalMs: number;
  /** Upper bound for the delay once failures start backing off. */
  maxIntervalMs?: number;
  /** Multiplier applied to the delay after each consecutive failure. */
  factor?: number;
  /** Run the task as soon as `start()` is called. Defaults to true. */
  immediate?: boolean;
}

export interface BackoffPoller {
  /** Runs the task immediately and (re)starts the schedule. */
  start: () => void;
  /** Runs the task now, resetting any accumulated backoff. */
  trigger: () => void;
  stop: () => void;
}

/**
 * Schedules a repeating async task, backing off exponentially while it keeps
 * failing so a down backend is not hammered on every tick. A rejected task or a
 * task resolving to `false` counts as a failure.
 */
export const createBackoffPoller = (
  task: () => Promise<boolean>,
  options: BackoffPollerOptions,
): BackoffPoller => {
  const { intervalMs } = options;
  const maxIntervalMs = Math.max(options.maxIntervalMs ?? 60000, intervalMs);
  const factor = options.factor ?? 2;

  let timerId: number | null = null;
  let currentDelay = intervalMs;
  let stopped = false;
  let running = false;
  let triggerPending = false;

  const clearTimer = () => {
    if (timerId !== null) {
      window.clearTimeout(timerId);
      timerId = null;
    }
  };

  const schedule = () => {
    clearTimer();
    if (stopped) {
      return;
    }
    timerId = window.setTimeout(() => {
      void run();
    }, currentDelay);
  };

  const run = async () => {
    if (stopped || running) {
      return;
    }

    running = true;
    try {
      const result = await task();
      currentDelay = result === false
        ? Math.min(currentDelay * factor, maxIntervalMs)
        : intervalMs;
    } catch {
      currentDelay = Math.min(currentDelay * factor, maxIntervalMs);
    } finally {
      running = false;
      if (triggerPending && !stopped) {
        triggerPending = false;
        void run();
        return;
      }
      schedule();
    }
  };

  return {
    start: () => {
      stopped = false;
      triggerPending = false;
      currentDelay = intervalMs;
      if (options.immediate === false) {
        schedule();
        return;
      }
      void run();
    },
    trigger: () => {
      currentDelay = intervalMs;
      if (running) {
        triggerPending = true;
        return;
      }
      void run();
    },
    stop: () => {
      stopped = true;
      triggerPending = false;
      clearTimer();
    },
  };
};
