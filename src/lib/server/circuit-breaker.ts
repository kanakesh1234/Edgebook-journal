/* SERVER-ONLY best-effort circuit breaker for external upstream calls.
 *
 * IMPORTANT: State is stored in serverless process memory, so this circuit breaker
 * is best-effort per warm Vercel instance and resets on cold starts. It prevents
 * repeated slow timeouts inside a warm instance without requiring an external service.
 */

export type CircuitState = "closed" | "open" | "half-open";

export interface CircuitBreakerOptions {
  /** Consecutive failures before opening the circuit. Default: 5. */
  failureThreshold?: number;
  /** Cooldown period in ms before allowing a half-open probe. Default: 30_000. */
  cooldownMs?: number;
}

export class CircuitOpenError extends Error {
  readonly service: string;
  readonly retryAfterMs: number;

  constructor(service: string, retryAfterMs: number) {
    super(`Upstream "${service}" circuit is temporarily open.`);
    this.name = "CircuitOpenError";
    this.service = service;
    this.retryAfterMs = retryAfterMs;
  }
}

export class CircuitBreaker {
  readonly service: string;
  private readonly failureThreshold: number;
  private readonly cooldownMs: number;
  private failures = 0;
  private openedAt: number | null = null;

  constructor(service: string, opts?: CircuitBreakerOptions) {
    this.service = service;
    this.failureThreshold = Math.max(1, opts?.failureThreshold ?? 5);
    this.cooldownMs = Math.max(1_000, opts?.cooldownMs ?? 30_000);
  }

  state(nowMs: number = Date.now()): CircuitState {
    if (this.openedAt === null) return "closed";
    if (nowMs - this.openedAt >= this.cooldownMs) return "half-open";
    return "open";
  }

  async exec<T>(fn: () => Promise<T>, nowMs: number = Date.now()): Promise<T> {
    const cur = this.state(nowMs);
    if (cur === "open" && this.openedAt !== null) {
      throw new CircuitOpenError(this.service, Math.max(0, this.cooldownMs - (nowMs - this.openedAt)));
    }
    try {
      const result = await fn();
      this.recordSuccess();
      return result;
    } catch (err) {
      this.recordFailure(nowMs);
      throw err;
    }
  }

  recordSuccess(): void {
    this.failures = 0;
    this.openedAt = null;
  }

  recordFailure(nowMs: number = Date.now()): void {
    this.failures += 1;
    if (this.failures >= this.failureThreshold) {
      this.openedAt = nowMs;
    }
  }
}

/** Shared per-instance registry of best-effort circuit breakers by upstream name. */
const breakers = new Map<string, CircuitBreaker>();

export function getCircuitBreaker(service: string, opts?: CircuitBreakerOptions): CircuitBreaker {
  let b = breakers.get(service);
  if (!b) {
    b = new CircuitBreaker(service, opts);
    breakers.set(service, b);
  }
  return b;
}
