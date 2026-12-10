import type {
  NexusEventBus as INexusEventBus,
  NexusEventLogItem,
  NexusEventMap,
  NexusEventType,
} from '../contracts';
import { sharedClock } from '../time/Clock';

type AnyListener = (payload: unknown) => void;

export class NexusEventBus implements INexusEventBus {
  private readonly listeners = new Map<NexusEventType, Set<AnyListener>>();
  private readonly history: NexusEventLogItem[] = [];
  private readonly maxHistory: number;
  private nextEventId = 1;

  constructor(maxHistory = 200) {
    this.maxHistory = Math.max(10, maxHistory);
  }

  on<K extends NexusEventType>(type: K, listener: (payload: NexusEventMap[K]) => void): () => void {
    let set = this.listeners.get(type);
    if (!set) {
      set = new Set();
      this.listeners.set(type, set);
    }
    set.add(listener as AnyListener);
    return () => {
      set?.delete(listener as AnyListener);
      if (set && set.size === 0) this.listeners.delete(type);
    };
  }

  emit<K extends NexusEventType>(type: K, payload: NexusEventMap[K]): void {
    if (type !== 'frame:updated') {
      this.history.push({
        id: this.nextEventId++,
        type,
        timestampEpochMs: sharedClock.nowEpochMs(),
        payload,
      });
      if (this.history.length > this.maxHistory) this.history.shift();
    }

    const set = this.listeners.get(type);
    if (!set || set.size === 0) return;

    for (const listener of [...set]) {
      try {
        listener(payload);
      } catch (err) {
        if (type !== 'system:error') {
          this.emit('system:error', {
            source: `EventBus(${type})`,
            message: err instanceof Error ? err.message : String(err),
            timestampEpochMs: sharedClock.nowEpochMs(),
          });
        }
      }
    }
  }

  getRecentEvents(limit = 50): readonly NexusEventLogItem[] {
    return limit <= 0 ? [] : this.history.slice(-limit);
  }

  clearHistory(): void {
    this.history.length = 0;
  }

  removeAllListeners(): void {
    this.listeners.clear();
  }
}
