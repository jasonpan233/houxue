import type { RequestMetrics } from "../types.js";
import { randomIntInclusive, sleep } from "./utils.js";

export interface RequestThrottleOptions {
  concurrency: number;
  jitterMinMs: number;
  jitterMaxMs: number;
  cooldownMinutes: number;
}

export class CrawlerCooldownError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "CrawlerCooldownError";
  }
}

export class RequestThrottle {
  private readonly concurrency: number;
  private readonly jitterMinMs: number;
  private readonly jitterMaxMs: number;
  private readonly cooldownMinutes: number;

  private activeCount = 0;
  private readonly queue: Array<() => void> = [];
  private consecutiveThrottleSignals = 0;
  private cooldownUntilTimestamp = 0;
  private retryCount = 0;
  private cooldownTriggerCount = 0;

  constructor(options: RequestThrottleOptions) {
    this.concurrency = Math.max(1, Math.floor(options.concurrency));
    this.jitterMinMs = options.jitterMinMs;
    this.jitterMaxMs = options.jitterMaxMs;
    this.cooldownMinutes = options.cooldownMinutes;
  }

  async withPermit<T>(task: () => Promise<T>) {
    await this.acquire();

    try {
      if (this.isCoolingDown()) {
        throw this.createCooldownError();
      }

      await sleep(randomIntInclusive(this.jitterMinMs, this.jitterMaxMs));
      return await task();
    } finally {
      this.release();
    }
  }

  recordRetry() {
    this.retryCount += 1;
  }

  recordSuccess() {
    this.consecutiveThrottleSignals = 0;
  }

  recordFailure(throttleSignal: boolean) {
    if (!throttleSignal) {
      this.consecutiveThrottleSignals = 0;
      return false;
    }

    this.consecutiveThrottleSignals += 1;
    if (this.consecutiveThrottleSignals < 3) {
      return false;
    }

    this.consecutiveThrottleSignals = 0;
    this.cooldownTriggerCount += 1;
    this.cooldownUntilTimestamp =
      Date.now() + this.cooldownMinutes * 60 * 1000;
    return true;
  }

  isCoolingDown() {
    return Date.now() < this.cooldownUntilTimestamp;
  }

  getCooldownRemainingSeconds() {
    return Math.max(
      0,
      Math.ceil((this.cooldownUntilTimestamp - Date.now()) / 1000),
    );
  }

  createCooldownError(message?: string) {
    const remainingSeconds = Math.max(1, this.getCooldownRemainingSeconds());
    const suffix = message ? `: ${message}` : "";
    return new CrawlerCooldownError(
      `Crawler cooldown is active for another ${remainingSeconds}s${suffix}`,
    );
  }

  getMetrics(): RequestMetrics {
    return {
      retryCount: this.retryCount,
      cooldownTriggerCount: this.cooldownTriggerCount,
    };
  }

  private async acquire() {
    if (this.activeCount < this.concurrency) {
      this.activeCount += 1;
      return;
    }

    await new Promise<void>((resolve) => {
      this.queue.push(resolve);
    });
    this.activeCount += 1;
  }

  private release() {
    this.activeCount = Math.max(0, this.activeCount - 1);
    const next = this.queue.shift();
    if (next) {
      next();
    }
  }
}
