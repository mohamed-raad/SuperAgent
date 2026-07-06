import type { HealthStatus, LiveQuotas } from "../types/index.js";
import { globalBus } from "../events/index.js";

export interface ProviderState {
  quotas: LiveQuotas;
  health: HealthStatus;
  latency_history_ms: number[];
  ttft_history_ms: number[];
  token_speed_history: number[];
  timeout_history: number[];
  retry_history: Array<{ timestamp: number; status: number }>;
  cooldown_until: number;
  consecutive_errors: number;
  uptime_start: number;
}

export class StateTracker {
  private states = new Map<string, ProviderState>();

  register(provider: string): void {
    if (this.states.has(provider)) return;
    this.states.set(provider, {
      quotas: {
        rpm_remaining: 0,
        tpm_remaining: 0,
        rpd_remaining: 0,
        rpm_limit: 0,
        tpm_limit: 0,
        rpd_limit: 0,
      },
      health: {
        online: true,
        latency_ms: 0,
        last_check: Date.now(),
        error_rate: 0,
        consecutive_failures: 0,
      },
      latency_history_ms: [],
      ttft_history_ms: [],
      token_speed_history: [],
      timeout_history: [],
      retry_history: [],
      cooldown_until: 0,
      consecutive_errors: 0,
      uptime_start: Date.now(),
    });
  }

  get(provider: string): ProviderState | undefined {
    return this.states.get(provider);
  }

  getAll(): Map<string, ProviderState> {
    return new Map(this.states);
  }

  updateQuotas(provider: string, quotas: LiveQuotas): void {
    const state = this.states.get(provider);
    if (!state) return;
    state.quotas = quotas;
    globalBus.emit("state:quotas", { provider, quotas });
  }

  recordLatency(provider: string, latency_ms: number): void {
    const state = this.states.get(provider);
    if (!state) return;
    state.latency_history_ms.push(latency_ms);
    if (state.latency_history_ms.length > 100) state.latency_history_ms.shift();
    state.health.latency_ms = this.average(state.latency_history_ms);
    globalBus.emit("state:latency", { provider, latency_ms });
  }

  recordTTFT(provider: string, ttft_ms: number): void {
    const state = this.states.get(provider);
    if (!state) return;
    state.ttft_history_ms.push(ttft_ms);
    if (state.ttft_history_ms.length > 100) state.ttft_history_ms.shift();
  }

  recordTokenSpeed(provider: string, tokens_per_sec: number): void {
    const state = this.states.get(provider);
    if (!state) return;
    state.token_speed_history.push(tokens_per_sec);
    if (state.token_speed_history.length > 100) state.token_speed_history.shift();
  }

  recordTimeout(provider: string, timeout_ms: number): void {
    const state = this.states.get(provider);
    if (!state) return;
    state.timeout_history.push(timeout_ms);
    if (state.timeout_history.length > 100) state.timeout_history.shift();
    globalBus.emit("state:timeout", { provider, timeout_ms });
  }

  getTimeoutRate(provider: string): number {
    const state = this.states.get(provider);
    if (!state) return 0;
    const total = state.timeout_history.length + state.latency_history_ms.length || 1;
    return state.timeout_history.length / total;
  }

  recordRetry(provider: string, status: number): void {
    const state = this.states.get(provider);
    if (!state) return;
    state.retry_history.push({ timestamp: Date.now(), status });
    if (state.retry_history.length > 100) state.retry_history.shift();
    globalBus.emit("state:retry", { provider, status });
  }

  recordError(provider: string): void {
    const state = this.states.get(provider);
    if (!state) return;
    state.consecutive_errors++;
    state.health.consecutive_failures++;
    const total = state.health.consecutive_failures + (state.latency_history_ms.length || 1);
    state.health.error_rate = state.health.consecutive_failures / total;
    state.health.last_check = Date.now();
    globalBus.emit("state:error", { provider, consecutive_errors: state.consecutive_errors });
  }

  recordSuccess(provider: string): void {
    const state = this.states.get(provider);
    if (!state) return;
    state.consecutive_errors = 0;
    state.health.online = true;
    state.health.last_check = Date.now();
  }

  setCooldown(provider: string, duration_ms: number): void {
    const state = this.states.get(provider);
    if (!state) return;
    state.cooldown_until = Date.now() + duration_ms;
    state.health.online = false;
    globalBus.emit("state:cooldown", { provider, until: state.cooldown_until });
  }

  isOnCooldown(provider: string): boolean {
    const state = this.states.get(provider);
    if (!state) return true;
    if (state.cooldown_until === 0) return false;
    if (Date.now() >= state.cooldown_until) {
      state.cooldown_until = 0;
      state.health.online = true;
      return false;
    }
    return true;
  }

  getQuotaRatio(provider: string): number {
    const state = this.states.get(provider);
    if (!state) return 0;
    const { rpm_remaining, rpm_limit, tpm_remaining, tpm_limit } = state.quotas;
    const rpm_ratio = rpm_limit > 0 ? rpm_remaining / rpm_limit : 1;
    const tpm_ratio = tpm_limit > 0 ? tpm_remaining / tpm_limit : 1;
    return (rpm_ratio + tpm_ratio) / 2;
  }

  private average(values: number[]): number {
    if (values.length === 0) return 0;
    return values.reduce((a, b) => a + b, 0) / values.length;
  }
}

export const globalState = new StateTracker();
