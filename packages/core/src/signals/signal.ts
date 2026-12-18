import { markDirty, nextVersion, requestFlush, Source, trackRead } from './graph.js';

/**
 * A signal is a mutable value source — the state cell everything else is built around.
 *
 * ```ts
 * import { signal } from '@mote-js/core';
 *
 * const count = signal(0);
 * count.get();                  // 0; inside an effect or a computed this also subscribes
 * count.set(1);                 // re-runs the affected effects
 * count.update(n => n + 1);
 * ```
 *
 * Equality is `Object.is`: writing `NaN` again is not a change, `0` and `-0` are. Objects are
 * compared by reference, so a new pointer to the same content is a change; there is no deep diff
 * on purpose.
 */
export class Signal<T> extends Source {
  private value: T;

  constructor(initial: T) {
    super();
    this.value = initial;
  }

  /** Read with a subscription: the current computation records the version it saw. */
  get(): T {
    trackRead(this);
    return this.value;
  }

  /** Read without a subscription: read "for yourself" during a write, or show a value while debugging. */
  peek(): T {
    return this.value;
  }

  /** Write. An equal value is a no-op: no version, no re-run. */
  set(next: T): void {
    if (Object.is(next, this.value)) {
      return;
    }
    this.value = next;
    this.version = nextVersion();
    if (this.observers.size > 0) {
      markDirty(this);
      requestFlush();
    }
  }

  /** Write derived from the current value. The starting value is read directly so the writer does not subscribe. */
  update(fn: (prev: T) => T): void {
    this.set(fn(this.value));
  }
}

export function signal<T>(initial: T): Signal<T> {
  return new Signal(initial);
}
