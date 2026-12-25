import { MoteError } from '../err-code/index.js';
import { Computation, nextVersion, refresh, trackRead } from './graph.js';

/**
 * A derived value: lazy, memoized, reactive.
 *
 * ```ts
 * import { computed, signal } from '@mote-js/core';
 *
 * const count = signal(0);
 * const isEven = computed(() => count.get() % 2 === 0);
 * isEven.get();   // true; the body runs no more often than count changes
 * ```
 *
 * The laziness is real: until somebody reads the value, the body has not run. After that it
 * recomputes only when at least one dependency returned a different value — a chain of computeds
 * inside one batch is evaluated once, and `E_CYCLE_DETECTED` catches self-reference before the
 * stack breaks.
 */
export class Computed<T> extends Computation {
  private isEvaluated = false;
  private value!: T;

  constructor(private readonly fn: () => T) {
    super();
  }

  /** Read with a subscription; brings the value up to date when needed. */
  get(): T {
    this.resolve();
    trackRead(this);
    return this.value;
  }

  /** Read without a subscription, same current value. */
  peek(): T {
    this.resolve();
    return this.value;
  }

  /** @internal */
  recompute(): void {
    const end = this.beginRun();
    // The flag is cleared before the body. A write into the node's own dependency during a run
    // has to leave it marked, otherwise the next change is lost: after `end()` the graph is clean.
    this.isDirty = false;
    this.isRunning = true;
    try {
      const next = this.fn();
      const hasChanged = !this.isEvaluated || !Object.is(next, this.value);
      this.value = next;
      this.isEvaluated = true;
      if (hasChanged) {
        this.version = nextVersion();
      }
    } finally {
      this.isRunning = false;
      end();
    }
  }

  private resolve(): void {
    if (this.isRunning) {
      throw new MoteError('E_CYCLE_DETECTED');
    }
    // The first read always computes; after that the graph decides by version.
    if (!this.isEvaluated) {
      this.recompute();
    } else if (this.isDirty) {
      refresh(this);
    }
  }
}

export function computed<T>(fn: () => T): Computed<T> {
  return new Computed(fn);
}
