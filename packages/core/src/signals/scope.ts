import { MoteError } from '../err-code/index.js';

/** A cancellation: returned by an effect body, registered through `onCleanup`. */
export type Cleanup = () => void;

/** Anything that can be disposed: an effect, a nested scope. */
export type Disposable = {
  dispose(): void;
};

/**
 * The current owner of newly created computations. Set for the duration of `Scope.run` and for
 * the duration of an effect or computed run — that is how child effects live exactly as long as
 * the run that created them.
 */
let activeScope: null | Scope = null;

/**
 * A new ownership region. Inside somebody else's `run` (or an effect body) it attaches to the
 * current owner and dies with it; outside any owner it lives until its own `dispose`.
 */
export function createScope(): Scope {
  const scope = new Scope();
  activeScope?.adopt(scope);
  return scope;
}

/** @internal */
export function getActiveScope(): null | Scope {
  return activeScope;
}

/** @internal */
export function setActiveScope(scope: null | Scope): void {
  activeScope = scope;
}

/**
 * An ownership region: a set of computations torn down by a single `dispose`.
 *
 * Needed where effects outlive one call: a component, a page, a request. Scopes nest —
 * `createScope` inside somebody else's `run` registers with the parent, so the parent's
 * `dispose` reaches the grandchildren.
 */
export class Scope implements Disposable {
  /** @internal */ callbacks: Cleanup[] = [];
  /** @internal */ readonly children = new Set<Disposable>();
  /** @internal */ isDisposed = false;
  parent: null | Scope = null;

  /** @internal */
  adopt(child: Disposable): void {
    if (child === this) {
      return;
    }
    this.children.add(child);
    if (child instanceof Scope) {
      child.parent = this;
    }
  }

  /** Idempotent: child computations first, then the scope's own callbacks. */
  dispose(): void {
    if (this.isDisposed) {
      return;
    }
    this.isDisposed = true;

    const children = [...this.children];
    this.children.clear();
    for (const child of children) {
      child.dispose();
    }

    const { callbacks } = this;
    this.callbacks = [];
    for (let i = callbacks.length - 1; i >= 0; i--) {
      callbacks[i]!();
    }

    const { parent } = this;
    this.parent = null;
    parent?.children.delete(this);
  }

  /**
   * A callback on disposal, in LIFO order. One that arrives after `dispose` runs immediately:
   * registering a cleanup that can never fire is worse than running it right away.
   */
  onDispose(fn: Cleanup): void {
    if (this.isDisposed) {
      fn();
      return;
    }
    this.callbacks.push(fn);
  }

  /**
   * Runs `fn` with this scope as the owner of everything created inside. Nesting is restored in
   * `finally`, so an exception never leaves the context shifted.
   */
  run<T>(fn: (scope: Scope) => T): T {
    if (this.isDisposed) {
      throw new MoteError('E_DISPOSED', { method: 'run' });
    }
    const prev = getActiveScope();
    setActiveScope(this);
    try {
      return fn(this);
    } finally {
      setActiveScope(prev);
    }
  }
}
