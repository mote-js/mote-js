/**
 * The dev server: Vite's module graph, a Mote document per url (8).
 *
 * One Vite server, `appType: 'custom'`, and our middleware behind Vite's own: a request for a module, an
 * asset or the HMR socket is Vite's to answer, and everything else is a page. A page is rendered by the same
 * `createHandler` a production server runs (6), reading `mote:routes/server` and `mote:styles` through
 * `ssrLoadModule` — so the loaders, the middleware chain and the critical-CSS collector in dev are the ones the
 * build will bundle, not a dev-only approximation of them.
 *
 * The reload rule of 8 falls out of that for free. Vite hands back a *new* module object once the virtual table
 * is invalidated, and the table is invalidated when a page appears or disappears; a `index.server.ts` that
 * changed is re-imported per request, because the table names it behind a getter rather than holding it. So
 * the handler is rebuilt when the routes changed and the loaders are read fresh every time — no restart, no
 * cache of a project's own code.
 *
 * Nothing listens on a port unless asked: `handle` is a `RequestHandler`, which a test can call with a request
 * it built, and `serve()` from `@mote-js/core/server` is what puts it on a socket.
 */

import { existsSync } from 'node:fs';
import path from 'node:path';

import { MoteError } from '../err-code/index.js';
import {
  buildAppPlugins,
  isModuleRequest,
  loadVite,
  mergeConfig,
  resolveAppRoot,
  resolveEntryFile,
  resolveEntryUrl,
  toPosixPath,
} from './runtime.js';

import type { InlineConfig, ViteDevServer } from 'vite';
import type { HandlerOptions, MiddlewareSource, RequestHandler } from '../server/index.js';
import type { StyleCollector } from './critical.js';
import type { AppOptions } from './runtime.js';

export type DevOptions = AppOptions & {
  /** Author comments in the markup, on in dev (2.12). */
  comments?: boolean;
  /** Extra Vite config; its plugins append to ours, its keys win (8). */
  config?: InlineConfig;
  /** Markup at the end of `<head>`, after the route's pieces and after the HMR client (5). */
  head?: string;
  /** Interface for `listen()`. Default Vite's own (`localhost`). */
  host?: string;
  /** Hydration anchors, on by default: dev is a browser that will run the chain (4). */
  hydrate?: boolean;
  readonly lang?: string;
  /** Middleware every dev request runs through, before the table's own (6). */
  middleware?: MiddlewareSource | readonly MiddlewareSource[];
  /** The answer for a url the table has nothing for; the handler's plain 404 by default (6). */
  notFound?: HandlerOptions['notFound'];
  /** What a throw in a loader or a middleware answers with; the dev error page by default (8). */
  onError?: HandlerOptions['onError'];
  /** Port for `listen()`. Default 5173, Vite's own; 0 takes a free one (8). */
  port?: number;
  /** Put the route's sheets in `<head>` (7.4). Default on; off is what a project linking CSS by hand wants. */
  styles?: boolean;
};

export type MoteDev = {
  close(): Promise<void>;
  /** The same handler a production server runs, ready for a `Request` (6). */
  handle(request: Request): Promise<Response>;
  /** Bind the socket and return the url to open (8). */
  listen(): Promise<string>;
  /** The Vite server behind it: the graph, the watcher, the HMR channel (8). */
  readonly server: ViteDevServer;
};

/** The characters text cannot carry inside the `<pre>` it is dropped into. */
const ESCAPED = new Map([
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
]);

/**
 * A dev server for one project (8).
 *
 * The client entry is checked rather than assumed: a project without `src/index.ts` gets a page that never
 * comes alive, and that is a confusing enough failure to be worth naming at startup.
 */
export async function createDevServer(options: DevOptions = {}): Promise<MoteDev> {
  const vite = await loadVite();
  const root = resolveAppRoot(options);
  const entry = resolveEntryUrl(options);
  if (entry !== undefined && !existsSync(resolveEntryFile(root, entry))) {
    throw new MoteError('E_ENTRY_MISSING', { path: toPosixPath(path.relative(root, resolveEntryFile(root, entry))) });
  }

  const base: InlineConfig = {
    appType: 'custom',
    // The framework owns the stack: a project tells us what it wants through these options, and PostCSS is
    // still read from the project's own `postcss.config.js`, which Vite finds on its own (7.3).
    configFile: false,
    plugins: buildAppPlugins(options),
    root,
    server: {
      ...(options.port === undefined ? {} : { port: options.port }),
      ...(options.host ? { host: options.host } : {}),
    },
  };
  const server = await vite.createServer(mergeConfig(base, options.config ?? {}));

  const runtime = await import('../server/index.js');
  // The document we write never passes through `transformIndexHtml`, so nothing adds the HMR client to it;
  // a module script in `<head>` runs before the entry in `<body>`, which is the order the socket wants (8).
  const hmr =
    server.config.server.hmr === false ? '' : `<script type="module" src="${server.config.base}@vite/client"></script>`;
  const head = [hmr, options.head ?? ''].filter((piece) => piece !== '').join('\n');
  /**
   * What the chain's throw answers with (8).
   *
   * A bare 500 is a production answer: the whole point of a server run at a desk is that the stack is already
   * in front of the author, so it is logged and written into the page. An `onError` of the project's own still
   * decides the response — it only loses the privilege of not seeing the error.
   */
  const onError: NonNullable<HandlerOptions['onError']> = async (error, context) => {
    const text = error instanceof Error ? (error.stack ?? error.message) : String(error);
    server.config.logger.error(text);
    if (options.onError) {
      return options.onError(error, context);
    }
    return new Response(`<!doctype html>\n<meta charset="utf-8">\n<pre>${escapeText(text)}</pre>`, {
      headers: { 'content-type': 'text/html; charset=utf-8' },
      status: 500,
    });
  };
  let table: unknown = null;
  let handler: null | RequestHandler = null;

  /**
   * The handler for the table as it stands (8).
   *
   * Identity is the signal: `ssrLoadModule` returns the same namespace until the module is invalidated, so a
   * new object is a changed route list — the only thing in the dev stack that has to be rebuilt rather than
   * re-read.
   */
  const buildHandler = async (): Promise<RequestHandler> => {
    const mod = (await server.ssrLoadModule('mote:routes/server')) as { routes: HandlerOptions['routes'] };
    if (handler && table === mod) {
      return handler;
    }
    table = mod;
    const styles: StyleCollector | undefined =
      options.styles === false
        ? undefined
        : ((await server.ssrLoadModule('mote:styles')) as { styles: StyleCollector }).styles;
    handler = runtime.createHandler({
      comments: options.comments,
      entry,
      head,
      hydrate: options.hydrate,
      lang: options.lang,
      middleware: options.middleware,
      notFound: options.notFound,
      onError,
      routes: mod.routes,
      styles,
    });
    return handler;
  };

  const handle: RequestHandler = async (request) => (await buildHandler())(request);

  server.middlewares.use((req, res, next) => {
    // Whatever Vite's own stack did not answer because it is a module, and everything the route table is
    // asked about, including a POST a project's middleware handles (6).
    const answer = async (): Promise<void> => {
      if (isModuleRequest(req.url ?? '/')) {
        next();
        return;
      }
      const result = await handle(runtime.toRequest(req));
      await runtime.sendNodeResponse(req, res, result);
    };
    // The listener connect calls is synchronous, so the promise is the middleware's own to settle: a rejection
    // that escaped would leave the request without an answer (6).
    void answer().catch((error: unknown) => {
      next(error);
    });
  });

  return {
    close: () => server.close(),
    handle,
    async listen() {
      await server.listen();
      const urls = server.resolvedUrls;
      // Vite spells its urls with a trailing slash; the caller appends a path to what it gets back (8).
      const root = urls?.local[0] ?? urls?.network[0] ?? `http://localhost:${options.port ?? 5173}`;
      if (urls) {
        return root.replace(/\/$/, '');
      }
      const address = server.httpServer?.address();
      const port = typeof address === 'object' && address !== null ? address.port : (options.port ?? 5173);
      return `http://${options.host ?? 'localhost'}:${port}`;
    },
    server,
  };
}

/** Markup text that cannot end the `<pre>` it sits in. */
function escapeText(text: string): string {
  return text.replaceAll(/[&<>]/g, (ch) => ESCAPED.get(ch) ?? ch);
}
