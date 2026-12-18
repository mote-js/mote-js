/**
 * The hot-replace glue of the generated route table (8).
 *
 * A dev server hands a changed file to whoever accepts it. Nothing in a browser accepts a `.html` module: the
 * table imports it dynamically, and a dynamic import is not something a module can be told to re-run, so
 * Vite's own answer to an edit under `src/pages` is a full document reload — and the value of every signal on
 * the page goes with it.
 *
 * The fix is one line in the generated module and this function. The table accepts updates to itself, which
 * makes the module that knows the page list the module that runs again, and the first thing that run does is
 * hand its records here, where the router already showing the page rebuilds the chain from them and writes
 * the old values back into it (8).
 */

import { readCurrentRouter } from './navigator.js';

import type { RouteRecord } from './matcher.js';

/**
 * Puts the page back from a table that was just built again (8).
 *
 * Called by the generated `mote:routes` module in dev, and by an author's own table module when they want the
 * same behaviour for a table they wrote. It resolves to `false` when there was nothing to replace: on the
 * first run of a table module the entry has not built a router yet, and a chain that no longer matches the
 * url is left standing rather than answered with a blank document.
 */
export function hotRoutes(records: readonly RouteRecord[]): Promise<boolean> {
  const router = readCurrentRouter();
  if (!router) {
    return Promise.resolve(false);
  }
  // Never a rejection: the caller is a module body, and a page whose chunk would not load has already been
  // named by the dev server's own log (8).
  return router.hot({ routes: records }).catch(() => false);
}
