/**
 * Turning a `{}` expression into a callable.
 *
 * The renderer is an interpreter: an expression written in the template becomes a function over the
 * instance scope, and the same function runs on the server (once, to produce markup) and on the client
 * (again and again, inside an effect). Nothing about the expression is analysed here — the names it uses
 * are looked up on the scope object at call time, which is what lets `{count++}` write through to the
 * signal instead of to a copy.
 *
 * `with` is the mechanism, and it is legal because a `Function` body is sloppy-mode code even when the
 * caller is an ES module. The alternative — rewriting every identifier into a scope lookup — needs a JS
 * tokenizer, and that is the job of the build-time compiler (step 8), which also removes the `eval` this
 * approach implies for strict CSP. A name missing from the scope falls through to the global object, so
 * `{new Date().toLocaleDateString()}` (2.1) works without being declared.
 *
 * Compilation is cached by source text: an expression written once in a template is compiled once per
 * process, and the cache is what makes re-rendering a list cheap.
 */

import { MoteError } from '../err-code/index.js';

/** Evaluates one template expression against a scope object. */
export type EvalFn = (scope: object) => unknown;

/** Cache keyed by expression source; two sites with the same text share one function. */
const compiled = new Map<string, EvalFn>();

/** Drop every cached function. Test hook: the cache outlives a module instance otherwise. */
export function clearExpressionCache(): void {
  compiled.clear();
}

/**
 * Compile an inline event body (2.6: `onclick="{count++}"`).
 *
 * The call site hands over the scope of the element the handler sits on — inside an `m-for` that scope
 * carries the item — and the event object is reachable as `$event`.
 */
export function compileEvent(source: string, at = -1): (scope: object, event: unknown) => unknown {
  const run = compileExpression(source, at);
  // One child scope per dispatch: `$event` has to be reachable inside `with`, and an event object is
  // short-lived, so nothing is worth caching here.
  return (scope, event) =>
    // The assertion says what `Object.create` cannot: the child of `scope` is still an object to read (2.6).
    run(Object.create(scope, { $event: { enumerable: true, value: event } }) as object);
}

/**
 * Compile `{expr}` to a function of a scope.
 *
 * @param source the JS text between the braces, as written
 * @param at offset of the expression in the template, used in the error when the text will not parse
 */
export function compileExpression(source: string, at = -1): EvalFn {
  const hit = compiled.get(source);
  if (hit) {
    return hit;
  }
  let fn: (scope: object) => unknown;
  try {
    // eslint-disable-next-line @typescript-eslint/no-implied-eval -- a `{}` expression is the author's own code, and compiling it is the feature (module note; step 8 drops this path for a strict CSP)
    fn = new Function('$s', `with ($s) { return (${source}); }`) as (scope: object) => unknown;
  } catch (error) {
    throw new MoteError('E_EXPRESSION_COMPILE', {
      at,
      cause: error instanceof Error ? error.message : String(error),
      expression: source,
    });
  }
  const wrapped: EvalFn = (scope) => fn(scope);
  compiled.set(source, wrapped);
  return wrapped;
}

/**
 * A loop scope whose variables are read, not captured (2.7 on the client).
 *
 * `loopScope` fixes the values, which is all one render needs. A keyed list that reorders has to move an
 * item's nodes to a new position without rebuilding them, and the bindings inside can only learn the new
 * `index` — or a new value under the same key — if the loop variables are getters over signals.
 */
export function liveLoopScope(
  parent: object,
  item: string,
  index: null | string,
  value: () => unknown,
  position: () => number,
): object {
  const defines: PropertyDescriptorMap = {
    [item]: { configurable: true, enumerable: true, get: value },
  };
  if (index) {
    defines[index] = { configurable: true, enumerable: true, get: position };
  }
  // The assertion is the whole point: `Object.create` answers `any` for want of a type for a prototype chain,
  // and the scope built here is exactly the object the caller handed as its parent (2.7).
  return Object.create(parent, defines) as object;
}

/** A child scope that adds the loop variables of `m-for` (2.7). */
export function loopScope(
  parent: object,
  item: string,
  value: unknown,
  index: null | string,
  position: number,
): object {
  const defines: PropertyDescriptorMap = {
    [item]: { configurable: true, enumerable: true, value, writable: true },
  };
  if (index) {
    defines[index] = { configurable: true, enumerable: true, value: position, writable: true };
  }
  return Object.create(parent, defines) as object;
}
