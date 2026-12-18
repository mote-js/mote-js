/**
 * The Node adapter: `node:http` in front of a `RequestHandler` (6, 8).
 *
 * The handler is fetch-shaped on purpose (6), and every runtime already speaks `Request` and `Response` — a
 * worker's fetch event, Bun, Deno, Hono, an Express route mounted as `app.all('*', (c) => handler(c.req.raw))`.
 * Node is the one host that still speaks streams, so this file is where the two meet: an `IncomingMessage`
 * becomes a `Request`, a `Response` becomes a status line, headers and a body written to the socket.
 *
 * Nothing here decides what a page is: no route table, no renderer, no cookies. A project that runs its own
 * server — `node:http`, a test that binds port 0, a PaaS that hands it a socket — mounts the same few
 * functions, and the handler stays the thing that can be tested with an object literal.
 *
 * The one thing `serve` adds beside the socket is `assets`: a folder of built files read from disk before the
 * handler is asked (8). Documents stay the handler's business, bytes stay the folder's, and a deployment that
 * puts the bundle behind a real host simply leaves the option out.
 *
 * A request body travels as a stream rather than a buffer: an admin form posts JSON, a recipe photo posts
 * megabytes, and neither should have to fit in memory before a middleware can refuse it. The cost is one
 * rule the adapter has to keep — a body nobody read is drained before the socket is released — because an
 * unanswered stream on a keep-alive connection is a request that never finishes.
 */

import { readFile, stat } from 'node:fs/promises';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import path from 'node:path';
import { Readable } from 'node:stream';

import { isResponse } from './load.js';

import type { Stats } from 'node:fs';
import type { ReadableStream as WebStream } from 'node:stream/web';
import type { RequestHandler } from './handler.js';

/** What `createAssetReader` answers: a built file, or `null` because this url is not one. */
export type AssetReader = (request: Request) => Promise<null | Response>;

/** Headers Node combines into one string when a request repeats them; a `Headers` wants the same text. */
type NodeHeaders = Record<string, string | string[] | undefined>;

export type ServeOptions = {
  /**
   * The built folder(s) a request may be answered from, before the handler is asked (8).
   *
   * Off by default: a deployment normally puts `dist/client` behind a host that knows ranges, compression and
   * its own cache, and a server that guessed at a folder would be a second host with worse answers. Named is
   * the same folder read by the process that renders the documents, which is what makes
   * `node dist/server/index.js` a working site rather than a page whose script 404s.
   */
  assets?: readonly string[] | string;
  /** The handler every request goes through (6). */
  handler: RequestHandler;
  /** Interface to bind. Default `127.0.0.1`; `0.0.0.0` is what a container asks for. */
  host?: string;
  /** Port to bind; 0 (the default) takes a free one, which is what a test wants (8). */
  port?: number;
};

export type ServerHandle = {
  close(): Promise<void>;
  readonly server: Server;
  /** The url to open, with the port the OS actually gave a `port: 0` request. */
  readonly url: string;
};

/**
 * The extension a folder of build output is asked for, and the type it goes out under (8).
 *
 * A list rather than a guess from the file name: a document is the route table's business, so `.html` is
 * missing here on purpose, and `robots.txt` — a file `public/` handed to the bundle — is not.
 */
const ASSET_TYPES: ReadonlyMap<string, string> = new Map([
  ['.css', 'text/css; charset=utf-8'],
  ['.gif', 'image/gif'],
  ['.jpeg', 'image/jpeg'],
  ['.jpg', 'image/jpeg'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.png', 'image/png'],
  ['.svg', 'image/svg+xml'],
  ['.txt', 'text/plain; charset=utf-8'],
  ['.webmanifest', 'application/manifest+json'],
  ['.webp', 'image/webp'],
  ['.woff2', 'font/woff2'],
  ['.woff', 'font/woff'],
]);

/** A name the client pass gave a chunk: `[name]-[hash].js`, which cannot change without the url changing. */
const HASHED_NAME = /-[A-Za-z0-9_-]{8}\.[A-Za-z0-9]+$/;

/** The reader tried before the handler, which is the whole of what `ServeOptions.assets` means (8). */
function chainAssets(dirs: readonly string[] | string, handler: RequestHandler): RequestHandler {
  const read = createAssetReader(dirs);
  return async (request: Request): Promise<Response> => (await read(request)) ?? handler(request);
}

/**
 * A reader for a folder of built files (8).
 *
 * The url has to name a file that is there, under one of the folders and not beside them: everything else — a
 * hidden segment, a path that walks out, a url with no extension — comes back `null`, which is the caller's way
 * of saying the handler should answer. Nothing is cached in memory: the folder is the build, and a build that
 * ran again is already on disk.
 */
export function createAssetReader(dirs: readonly string[] | string): AssetReader {
  const roots = (typeof dirs === 'string' ? [dirs] : [...dirs]).map((dir) => path.resolve(dir));
  return async (request: Request): Promise<null | Response> => {
    const name = readAssetName(request.url);
    if (name === null) {
      return null;
    }
    for (const root of roots) {
      const file = path.resolve(root, `.${name}`);
      // `resolve` has already eaten any `..`, so the test is whether anything is left outside the folder.
      if (!file.startsWith(root + path.sep)) {
        continue;
      }
      const answer = await readAsset(request, file);
      if (answer !== null) {
        return answer;
      }
    }
    return null;
  };
}

/**
 * A `(req, res)` listener for `createServer`, from a fetch-shaped handler (8).
 *
 * Errors end the request rather than hang it: an exception that escapes a loader is a 500, and a socket left
 * open with no status line is the browser's problem until it times out.
 */
export function createNodeHandler(handler: RequestHandler): (req: IncomingMessage, res: ServerResponse) => void {
  return (req, res) => {
    const request = toRequest(req);
    void (async () => {
      let result: Response;
      try {
        result = await handler(request);
      } catch (error) {
        result = isResponse(error)
          ? error
          : new Response('Internal Server Error', {
              headers: { 'content-type': 'text/plain; charset=utf-8' },
              status: 500,
            });
      }
      // A middleware that answered before reading the form still owes the socket the bytes of that form.
      if (!request.bodyUsed) {
        req.resume();
      }
      try {
        await sendNodeResponse(req, res, result);
      } catch {
        // The visitor hung up mid-write: there is no answer left to send.
        res.destroy();
      }
    })().catch(() => {
      // A throw the two guards above did not catch still owes the socket a status line rather than the
      // browser's timeout (8).
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'text/plain; charset=utf-8' });
      }
      res.end();
    });
  };
}

function first(value: string | string[] | undefined): string | undefined {
  return Array.isArray(value) ? value[0] : value;
}

/** Whether this method can carry a body. A GET with one is not something a handler should invent a stream for. */
function hasReadableBody(method: string): boolean {
  return method !== 'GET' && method !== 'HEAD';
}

/** The file as a response, `null` when the folder holds no such thing (8). */
async function readAsset(request: Request, file: string): Promise<null | Response> {
  let info: Stats;
  try {
    info = await stat(file);
  } catch {
    return null;
  }
  if (!info.isFile()) {
    return null;
  }
  const type = ASSET_TYPES.get(path.extname(file).toLowerCase());
  if (type === undefined) {
    return null;
  }
  const modified = info.mtime.toUTCString();
  const cache = HASHED_NAME.test(path.basename(file)) ? 'public, max-age=31536000, immutable' : 'no-cache';
  // A browser that was given this `Last-Modified` asks with the same text, so the comparison stays a string.
  if (request.headers.get('if-modified-since') === modified) {
    return new Response(null, { headers: { 'cache-control': cache }, status: 304 });
  }
  const body = await readFile(file);
  return new Response(body, {
    headers: {
      'cache-control': cache,
      'content-length': String(body.byteLength),
      'content-type': type,
      'last-modified': modified,
    },
    status: 200,
  });
}

/** The url's path as a file the reader may open, `null` when the extension says it is not ours (8). */
function readAssetName(raw: string): null | string {
  let pathname: string;
  try {
    pathname = decodeURIComponent(new URL(raw).pathname);
  } catch {
    // A url the transport could not name is the handler's problem, and the handler answers 404 for it.
    return null;
  }
  const bare = pathname.replace(/\/+$/, '');
  if (bare === '' || !bare.startsWith('/')) {
    return null;
  }
  const segments = bare.slice(1).split('/');
  // `.vite/manifest.json` is the build's own note about itself, and a host has no business handing it out.
  if (segments.some((segment) => segment === '' || segment === '.' || segment === '..' || segment.startsWith('.'))) {
    return null;
  }
  const last = segments[segments.length - 1] ?? '';
  return ASSET_TYPES.has(path.extname(last).toLowerCase()) ? bare : null;
}

/** The header record Node accepts, with the cookies taken apart again. */
function readHeaders(result: Response): Record<string, string | string[]> {
  const out: Record<string, string | string[]> = {};
  for (const [name, value] of result.headers) {
    out[name] = value;
  }
  const cookies = result.headers.getSetCookie();
  if (cookies.length > 0) {
    out['set-cookie'] = cookies;
  }
  return out;
}

/** `statusText` travels only if the response named one: a bare `Response` has an empty reason phrase. */
function readStatusText(result: Response): string | undefined {
  return result.statusText === '' ? undefined : result.statusText;
}

/**
 * Writes a `Response` to a Node reply (8).
 *
 * The body is streamed, so a large document does not wait for its own bytes to be collected. `Set-Cookie` is
 * the one header that must keep its plurality: read back through `Headers` it is a single joined line, which
 * two cookies would not survive.
 */
export async function sendNodeResponse(req: IncomingMessage, res: ServerResponse, result: Response): Promise<void> {
  const headers = readHeaders(result);
  if (req.method === 'HEAD') {
    // A HEAD answer carries the length of the GET it stands for, and no body (RFC 9110 9.3.2).
    res.writeHead(result.status, readStatusText(result), headers);
    res.end();
    return;
  }
  res.writeHead(result.status, readStatusText(result), headers);
  if (result.body === null) {
    res.end();
    return;
  }
  const stream = Readable.fromWeb(result.body as unknown as WebStream<Uint8Array>);
  await new Promise<void>((resolve, reject) => {
    stream.on('error', reject);
    res.on('error', reject);
    res.on('close', resolve);
    stream.pipe(res);
  });
}

/**
 * Binds a handler to a socket (8).
 *
 * This is the whole of a Mote production server: `buildApp()` produces the bundles, a project's `server.js`
 * imports the handler and calls this. Anything beyond it — TLS, HTTP/2, a framework's router in front — is
 * the project's, and none of it changes what a request becomes.
 *
 * With `assets` the file is looked for first and the handler is what answers when it is not there, so a
 * `notFound` page of the project's own stays the answer for an unknown url. A server built out of
 * `createNodeHandler` composes the same thing with the reader it was handed: a request a folder does not hold
 * is whatever the handler was already going to say about it.
 */
export function serve(options: ServeOptions): Promise<ServerHandle> {
  const host = options.host ?? '127.0.0.1';
  const handler = options.assets === undefined ? options.handler : chainAssets(options.assets, options.handler);
  const server = createServer(createNodeHandler(handler));
  return new Promise<ServerHandle>((resolve, reject) => {
    server.once('error', reject);
    server.listen(options.port ?? 0, host, () => {
      const bound = server.address();
      const port = typeof bound === 'object' && bound !== null ? bound.port : (options.port ?? 0);
      resolve({
        close: () =>
          new Promise<void>((done, failed) => {
            server.close((error) => {
              if (error) {
                failed(error);
              } else {
                done();
              }
            });
          }),
        server,
        url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`,
      });
    });
  });
}

function toHeaders(raw: NodeHeaders): Headers {
  const out = new Headers();
  for (const [name, value] of Object.entries(raw)) {
    if (value === undefined) {
      continue;
    }
    // Node keeps a repeated header as an array only for the few it must not join; joining the rest is what
    // the spec says a reader sees, so an array is written as the comma text Node itself would have made.
    out.set(name, Array.isArray(value) ? value.join(', ') : value);
  }
  return out;
}

/**
 * A `Request` out of a Node request (6, 8).
 *
 * `x-forwarded-proto` and `x-forwarded-host` win because behind a proxy the socket says `http` and the
 * browser's address says `https`, and a redirect built from the socket drops the visitor to a scheme the
 * host may not even serve. The stream has to stay in buffer mode: `fetch` refuses a body of strings, so a
 * host that called `setEncoding` on the request would have to hand back bytes before reaching this.
 */
export function toRequest(req: IncomingMessage): Request {
  const headers = toHeaders(req.headers);
  const proto = first(req.headers['x-forwarded-proto']) ?? 'http';
  const host = first(req.headers['x-forwarded-host']) ?? headers.get('host') ?? 'localhost';
  const url = `${proto}://${host}${req.url ?? '/'}`;
  const method = req.method ?? 'GET';
  const body = hasReadableBody(method) ? (Readable.toWeb(req) as unknown as ReadableStream) : undefined;
  return new Request(url, {
    headers,
    method,
    // `half`: the stream is read once, and nothing here writes back to it (fetch's own rule for a Node body).
    ...(body === undefined ? {} : { body, duplex: 'half' as const }),
  });
}
