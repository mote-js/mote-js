import { batch, Computation, enqueue, runCleanups, untrack, unlink } from './graph.js';
import { getActiveScope, type Cleanup, type Disposable, type Scope } from './scope.js';

/**
 * A side effect: runs immediately, re-runs when a dependency returns a different value. The
 * function returned by the body cancels the previous run; it is called strictly before the next
 * execution and on `dispose`.
 *
 * ```ts
 * import { effect, signal } from '@mote-js/core';
 *
 * const count = signal(0);
 * const stop = effect(() => {
 *   const id = setInterval(tick, 1000);
 *   console.log(count.get());
 *   return () => clearInterval(id);
 * });
 * stop.dispose();
 * ```
 *
 * Effects created inside the body inherit the run's inner scope: on a re-run the old ones are
 * disposed, on `dispose` they go with the effect.
 */
export class Effect extends Computation implements Disposable {
  /** @internal */ disposed = false;
  /** @internal the owner the effect was registered with at creation */
  private owner: Scope | null = null;

  constructor(private readonly fn: () => void | Cleanup) {
    super();
    // The first run is direct, not through the queue: dependencies are not collected yet.
    this.dirty = false;
    this.owner = getActiveScope();
    this.owner?.adopt(this);
    this.recompute();
  }

  /** @internal The effect is the only lazy node that runs on its own: it sits in the queue. */
  override onMarked(): void {
    if (!this.disposed) enqueue(this);
  }

  /** @internal */
  override runIfChanged(): void {
    if (this.disposed) return;
    super.runIfChanged();
  }

  /** @internal */
  recompute(): void {
    if (this.disposed) return;
    const end = this.beginRun();
    // Before the body, not in `finally`: a write to a dependency read during the run marks the
    // effect again, and that mark has to reach the queue.
    this.dirty = false;
    try {
      const cleanup = this.fn();
      if (typeof cleanup === 'function') this.cleanups.push(cleanup);
    } finally {
      end();
    }
  }

  /** Detaches from value sources, runs cleanups, disposes child computations. Idempotent. */
  dispose(): void {
    if (this.disposed) return;
    this.disposed = true;
    runCleanups(this);
    this.owned?.dispose();
    unlink(this);
    this.owner?.children.delete(this);
    this.owner = null;
  }
}

export function effect(fn: () => void | Cleanup): Effect {
  return new Effect(fn);
}

export { batch, untrack };
