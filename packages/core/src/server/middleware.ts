/**
 * Middleware: one answer for every request, taken before a page is drawn (5, 6).
 *
 * The shape is the one both a session check and a cache header need: a function that gets the request and a
 * `next`, and either returns a `Response` of its own or lets the request through. A route's `index.server.ts`
 * may export the same thing, so a guard can live beside the page it guards, and the global list stays the
 * place for what every page owes — the canonical host, a `request-id`, a cookie banner.
 *
 * A middleware that returns a `Response` ends the request: no loader runs, nothing renders. That is also how a
 * 401 and a redirect are expressed, which is why there is no separate "block" return value — a status code is
 * a response, and inventing a second way to say one only leaves two behaviours to keep in sync.
 */

import { MoteError } from '../err-code/index.js';
import { isResponse } from './load.js';

import type { CookieStore } from './cookies.js';

export type Middleware = {
  (context: MiddlewareContext, next: Next): MiddlewareResult | Promise<MiddlewareResult>;
  /** Set by `defineMiddleware`, so a module's other exports are never mistaken for the chain. */
  readonly __moteMiddleware: true;
};

/** What a middleware may read about the request. */
export type MiddlewareContext = {
  readonly cookies: CookieStore;
  readonly headers: Headers;
  readonly method: string;
  /** Parameters of the matched route, empty before the table is consulted or for a url it does not know. */
  readonly params: Readonly<Record<string, string>>;
  readonly path: string;
  readonly request: Request;
  /** `pathname + search + hash`, as the router saw it. */
  readonly url: string;
};

/**
 * What a middleware answers with: a `Response` to stop the chain at, or nothing to let it go on (5).
 *
 * `void` is the spelling of the second case — a middleware that only sets a header or writes the log has no
 * value to hand back, and `undefined` alone would reject its inferred return type.
 */
// eslint-disable-next-line @typescript-eslint/no-invalid-void-type -- middleware that passes has nothing to answer with.
export type MiddlewareResult = null | Response | undefined | void;

/** Anything the `middleware` field of a table entry or a server module may hold. */
export type MiddlewareSource =
  | ((context: MiddlewareContext, next: Next) => MiddlewareResult | Promise<MiddlewareResult>)
  | Middleware;

/** Runs the rest of the chain and gives back whatever it answered with. */
export type Next = () => Promise<Response>;

/** Marks a function as middleware (5). */
export function defineMiddleware(
  fn: (context: MiddlewareContext, next: Next) => MiddlewareResult | Promise<MiddlewareResult>,
): Middleware {
  const middleware = fn as Middleware;
  Object.defineProperty(middleware, '__moteMiddleware', { configurable: false, enumerable: false, value: true });
  return middleware;
}

/** Whether a value carries the `defineMiddleware` brand. A plain function is middleware too — see `normalizeMiddleware`. */
export function isMiddleware(value: unknown): value is Middleware {
  return typeof value === 'function' && (value as { __moteMiddleware?: unknown }).__moteMiddleware === true;
}

/** Reads the chain out of a server module or an option list: one function, a list, or nothing (5). */
export function normalizeMiddleware(
  value: MiddlewareSource | null | readonly MiddlewareSource[] | undefined,
): Middleware[] {
  if (value === undefined || value === null) {
    return [];
  }
  const list = Array.isArray(value) ? value : [value];
  const out: Middleware[] = [];
  for (const entry of list) {
    if (typeof entry !== 'function') {
      throw new MoteError('E_MIDDLEWARE_SOURCE', { detail: 'the exported `middleware` is not a function' });
    }
    out.push(entry as Middleware);
  }
  return out;
}

/**
 * Runs the chain, then `end` (6).
 *
 * Three ways a middleware lets a request through, and all three mean the same thing: it awaited `next()` and
 * returned what it gave back, it awaited `next()` and returned nothing, or it returned nothing at all. The
 * last one is why the chain runs `next` on the middleware's behalf when it forgot: an author who wrote a
 * check and no `return` meant "carry on", not "answer with nothing".
 */
export async function runMiddleware(
  list: readonly Middleware[],
  context: MiddlewareContext,
  end: () => Promise<Response>,
): Promise<Response> {
  const step = async (index: number): Promise<Response> => {
    const middleware = list[index];
    if (!middleware) {
      return end();
    }
    let passed: null | Response = null;
    const onward = (): null | Response => passed;
    const next: Next = async () => {
      if (passed !== null) {
        throw new MoteError('E_MIDDLEWARE_NEXT', { detail: '`next()` called twice by one middleware' });
      }
      passed = await step(index + 1);
      return passed;
    };
    let result: MiddlewareResult;
    try {
      result = await middleware(context, next);
    } catch (error) {
      // A thrown Response is an answer, which is how `throw redirect('/login')` reads in a guard.
      if (isResponse(error)) {
        return error;
      }
      throw error;
    }
    if (result === undefined || result === null) {
      // Read through a call: the write belongs to `next`, and a variable TypeScript cannot see changing is
      // still the `null` it was born as as far as the checker is concerned (6).
      return onward() ?? step(index + 1);
    }
    if (!isResponse(result)) {
      throw new MoteError('E_MIDDLEWARE_RESULT', {
        detail: `middleware returned ${typeof result} instead of a Response or nothing`,
      });
    }
    return result;
  };
  return step(0);
}
