import { batch, Computation, enqueue, runCleanups, unlink, untrack } from './graph.js';
import { type Cleanup, type Disposable, getActiveScope, type Scope } from './scope.js';

/**
 * The body of an effect: the cleanup of the run it ends, or nothing (3).
 *
 * A body that only does its side effect is the common case, and its inferred return type is `void` — which is
 * what the second constituent stands for, not a value the author may hand back.
 */
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- a body with no cleanup returns nothing.
export type EffectBody = () => Cleanup | void;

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
  /** @internal */ isDisposed = false;
  /** @internal the owner the effect was registered with at creation */
  private owner: null | Scope = null;

  constructor(private readonly fn: EffectBody) {
    super();
    // The first run is direct, not through the queue: dependencies are not collected yet.
    this.isDirty = false;
    this.owner = getActiveScope();
    this.owner?.adopt(this);
    this.recompute();
  }

  /** Detaches from value sources, runs cleanups, disposes child computations. Idempotent. */
  dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;
    runCleanups(this);
    this.owned?.dispose();
    unlink(this);
    this.owner?.children.delete(this);
    this.owner = null;
  }

  /** @internal The effect is the only lazy node that runs on its own: it sits in the queue. */
  override onMarked(): void {
    if (!this.isDisposed) {
      enqueue(this);
    }
  }

  /** @internal */
  recompute(): void {
    if (this.isDisposed) {
      return;
    }
    const end = this.beginRun();
    // Before the body, not in `finally`: a write to a dependency read during the run marks the
    // effect again, and that mark has to reach the queue.
    this.isDirty = false;
    try {
      const cleanup = this.fn();
      if (typeof cleanup === 'function') {
        this.cleanups.push(cleanup);
      }
    } finally {
      end();
    }
  }

  /** @internal */
  override runIfChanged(): void {
    if (this.isDisposed) {
      return;
    }
    super.runIfChanged();
  }
}

export function effect(fn: EffectBody): Effect {
  return new Effect(fn);
}

export { batch, untrack };
