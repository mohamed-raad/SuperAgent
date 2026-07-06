export interface RetryConfig {
  max_retries: number;
  base_delay_ms: number;
  max_delay_ms: number;
}

const DEFAULT_CONFIG: RetryConfig = {
  max_retries: 3,
  base_delay_ms: 1000,
  max_delay_ms: 30000,
};

export class RetryPolicy {
  private config: RetryConfig;

  constructor(config?: Partial<RetryConfig>) {
    this.config = { ...DEFAULT_CONFIG, ...config };
  }

  isTransientError(status: number): boolean {
    return status === 429 || status === 503 || status === 413;
  }

  isPermanentError(status: number): boolean {
    return status === 400 || status === 401 || status === 403;
  }

  shouldRetry(attempt: number, status: number): boolean {
    if (this.isPermanentError(status)) return false;
    if (!this.isTransientError(status)) return false;
    return attempt < this.config.max_retries;
  }

  getDelay(attempt: number): number {
    const delay = this.config.base_delay_ms * Math.pow(2, attempt);
    return Math.min(delay, this.config.max_delay_ms);
  }

  async wait(attempt: number): Promise<void> {
    const delay = this.getDelay(attempt);
    const jitter = delay * 0.1 * (Math.random() * 2 - 1);
    await new Promise(r => setTimeout(r, delay + jitter));
  }
}

export const globalRetryPolicy = new RetryPolicy();
