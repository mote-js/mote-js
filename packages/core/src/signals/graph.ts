/**
 * The reactivity graph.
 *
 * A single idea drives it: every value source has a version number that grows only when the
 * value actually changes. A subscription is a pair — node plus the version seen at read time.
 * A write marks subscribers as "possibly stale", not as "recompute": before a run the
 * dependencies are compared by version, so an upstream that settled on the same value does not
 * propagate down. Glitch-freedom, one run per batch and lazy computed all follow from that.
 */
import { MoteError } from '../err-code/index.js';
import { type Cleanup, getActiveScope, Scope, setActiveScope } from './scope.js';

/**
 * Limit on queue passes within one flush. An effect that writes to a signal it depends on
 * drives the queue forever — that is a loop, and it must be named here instead of as a stack
 * overflow.
 */
const FLUSH_PASS_LIMIT = 1000;

/** The computation currently collecting reads. `null` inside `untrack`, inside `peek` and outside any computation. */
let activeComp: Computation | null = null;

let batchDepth = 0;

/** Monotonic change counter; `0` means "this value has never changed". */
let clock = 0;

let isFlushing = false;

/** Effect queue: marked effects land here, flush runs them in level order. */
let queue: Computation[] = [];

/** A value source: whatever subscriptions are taken on. */
export abstract class Source {
  /** @internal who reads this value */
  readonly observers = new Set<Computation>();
  /** @internal version of the last actual value change */
  version = 0;
}

/** A subscriber that rebuilds its dependencies on every run: computed and effect. */
export abstract class Computation extends Source {
  cleanups: Cleanup[] = [];
  /** @internal dependencies of the previous run: node → version seen at read time */
  deps: Map<Source, number> = new Map();
  /** @internal the value may be stale and needs checking */
  isDirty = true;
  /** @internal whether the node already sits in the queue */
  isQueued = false;
  /** @internal the body is executing right now — the flag that catches self-reference */
  isRunning = false;
  /** @internal deepest dependency level: sets run order inside a flush */
  level = 0;
  /** @internal dependencies of the current run; `null` when no run is in progress */
  nextDeps: Map<Source, number> | null = null;
  /** @internal child computations of the last run */
  owned: null | Scope = null;

  /** @internal */
  hasStaleSource(): boolean {
    for (const [dep, seen] of this.deps) {
      refresh(dep);
      if (dep.version !== seen) {
        return true;
      }
    }
    return false;
  }

  /** Reaction to "possibly stale". An effect enqueues itself; a computed stays lazy. */
  onMarked(): void {
    // The lazy node is the base answer: it waits for `hasStaleSource` when something reads it.
  }

  /** The body: recompute a value (computed) or perform a side effect (effect). */
  abstract recompute(): void;

  /**
   * Runs only if a dependency returned a different value.
   *
   * The `isDirty` flag is cleared before the check: a false alarm (upstream settled on the same
   * value) must not leave the node marked forever.
   */
  /** @internal */
  runIfChanged(): void {
    if (!this.isDirty) {
      return;
    }
    this.isDirty = false;
    if (this.hasStaleSource()) {
      this.recompute();
    }
  }

  /**
   * Prepares a run: cancels the previous one, disposes child computations, opens an empty
   * dependency collection and an inner scope for new effects. Returns the completion function —
   * call it in `finally`, otherwise the context stays shifted.
   */
  protected beginRun(): Cleanup {
    runCleanups(this);
    this.owned?.dispose();

    const prevComp = activeComp;
    const prevScope = getActiveScope();
    const owned = new Scope();
    this.owned = owned;
    prevScope?.adopt(owned);
    this.nextDeps = new Map();
    setActiveComputation(this);
    setActiveScope(owned);

    let isDone = false;
    return () => {
      if (isDone) {
        return;
      }
      isDone = true;
      setActiveComputation(prevComp);
      setActiveScope(prevScope);
      this.commitDeps();
    };
  }

  /** The subscription set is replaced by the collected one: nodes read in the previous run but not in this one release the observer. */
  protected commitDeps(): void {
    const next = this.nextDeps;
    this.nextDeps = null;
    if (!next) {
      return;
    }

    for (const dep of this.deps.keys()) {
      if (!next.has(dep)) {
        dep.observers.delete(this);
      }
    }
    let level = 0;
    for (const dep of next.keys()) {
      dep.observers.add(this);
      // One above the deepest thing this node reads — the number a flush sorts by (see the queue note).
      const deeper = dep instanceof Computation ? dep.level : 0;
      if (deeper > level) {
        level = deeper;
      }
    }
    this.level = level + 1;
    this.deps = next;
  }
}

/**
 * Groups writes: effects run once at the end and intermediate values never escape. A nested
 * batch does not flush — it waits for the outer one.
 */
export function batch<T>(fn: () => T): T {
  batchDepth++;
  try {
    return fn();
  } finally {
    batchDepth--;
    if (batchDepth === 0) {
      flush();
    }
  }
}

/** @internal */
export function enqueue(comp: Computation): void {
  if (comp.isQueued) {
    return;
  }
  comp.isQueued = true;
  queue.push(comp);
}

/**
 * Runs the marked effects.
 *
 * Order is by level, not by insertion time: an effect that reads a second-level computation has
 * to run after the one that updates the first level, otherwise it sees a mixed state. Effects
 * born during the flush are picked up by the same loop.
 */
export function flush(): void {
  if (isFlushing || batchDepth > 0 || queue.length === 0) {
    return;
  }
  isFlushing = true;
  let passes = 0;
  try {
    while (queue.length > 0) {
      if (++passes > FLUSH_PASS_LIMIT) {
        throw new MoteError('E_EFFECT_LOOP', { passes, pending: queue.length });
      }
      const items = queue;
      queue = [];
      items.sort((a, b) => a.level - b.level);
      for (const comp of items) {
        comp.isQueued = false;
        comp.runIfChanged();
      }
    }
  } finally {
    // The queue is not discarded: nodes left behind by an exception stay marked, and the next
    // flush has to catch up with them. Only the flush flag is cleared.
    isFlushing = false;
  }
}

/** @internal */
export function getActiveComputation(): Computation | null {
  return activeComp;
}

/**
 * Marks subscribers as possibly dirty, walking down the graph.
 *
 * An already marked node is not walked again: its subtree was marked by the run that marked it,
 * so the traversal stays linear in the number of edges.
 */
export function markDirty(node: Source): void {
  for (const obs of node.observers) {
    if (obs.isDirty) {
      continue;
    }
    obs.isDirty = true;
    obs.onMarked();
    markDirty(obs);
  }
}

/** @internal Next version number. Called only where the value really changed. */
export function nextVersion(): number {
  return ++clock;
}

/**
 * Registers a cleanup with the current owner: an effect, or a scope when there is no effect.
 *
 * Outside both there is nothing to register: an error rather than a silent no-op, because the
 * leak would only surface later as a component that cannot be torn down.
 */
export function onCleanup(fn: Cleanup): void {
  const comp = activeComp;
  if (comp) {
    comp.cleanups.push(fn);
    return;
  }
  const scope = getActiveScope();
  if (scope) {
    scope.onDispose(fn);
    return;
  }
  throw new MoteError('E_NO_OWNER');
}

/**
 * Brings a node up to date. A signal is always current — it holds no derived state.
 *
 * `isRunning` means a cycle: the computation reaches itself through somebody else's body.
 */
export function refresh(node: Source): void {
  if (node instanceof Computation) {
    if (node.isRunning) {
      throw new MoteError('E_CYCLE_DETECTED');
    }
    node.runIfChanged();
  }
}

/** @internal Outside a batch, a write runs the queue immediately. */
export function requestFlush(): void {
  if (batchDepth === 0) {
    flush();
  }
}

/** Cleanups of the previous run: strictly before the next execution and on dispose. */
function runCleanups(comp: Computation): void {
  const { cleanups } = comp;
  comp.cleanups = [];
  for (const fn of cleanups) {
    fn();
  }
}

/**
 * Points the graph at the computation whose body is running; `null` means nothing is.
 *
 * One funnel for the writes, so a run that ends through its completion function and one that ends through
 * `untrack` leave the same state behind.
 */
function setActiveComputation(comp: Computation | null): void {
  activeComp = comp;
}

/** Subscription on read: the node is recorded together with its current — already fresh — version. */
export function trackRead(node: Source): void {
  activeComp?.nextDeps?.set(node, node.version);
}

/** @internal Detaching from value sources; used by Effect.dispose. */
export function unlink(comp: Computation): void {
  for (const dep of comp.deps.keys()) {
    dep.observers.delete(comp);
  }
  comp.deps.clear();
  comp.isQueued = false;
}

/** Reads inside do not subscribe. Writes behave as usual. */
export function untrack<T>(fn: () => T): T {
  const prev = activeComp;
  setActiveComputation(null);
  try {
    return fn();
  } finally {
    setActiveComputation(prev);
  }
}

/** @internal Run cleanups exposed to the module: Effect.dispose needs them. */
export { runCleanups };
