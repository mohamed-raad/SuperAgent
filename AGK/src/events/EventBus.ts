type EventHandler<T = unknown> = (payload: T) => void | Promise<void>;

export class EventBus {
  private handlers = new Map<string, Set<EventHandler>>();

  on<T>(event: string, handler: EventHandler<T>): void {
    const existing = this.handlers.get(event) ?? new Set();
    existing.add(handler as EventHandler);
    this.handlers.set(event, existing);
  }

  off<T>(event: string, handler: EventHandler<T>): void {
    const existing = this.handlers.get(event);
    if (!existing) return;
    existing.delete(handler as EventHandler);
    if (existing.size === 0) this.handlers.delete(event);
  }

  async emit<T>(event: string, payload: T): Promise<void> {
    const existing = this.handlers.get(event);
    if (!existing) return;
    const results: Array<void | Promise<void>> = [];
    for (const handler of existing) {
      results.push(handler(payload));
    }
    await Promise.all(results);
  }

  clear(): void {
    this.handlers.clear();
  }
}

export const globalBus = new EventBus();
