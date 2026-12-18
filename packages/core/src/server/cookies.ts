/**
 * Cookies: what the request carried, and what the response will say back (5, 6).
 *
 * A middleware and a loader both get one view of the request's cookies and one place to write. Writes are
 * collected instead of sent: a request that sets two cookies answers with two `Set-Cookie` headers, and a
 * navigation that ends in a redirect still has to carry them — a header written to a response nobody returns
 * is a session that never starts. A write is checked as it happens, so a value the header could not carry is
 * refused by the code that chose it instead of by the response being composed after the error handling ended.
 *
 * Reading is deliberately forgiving. A header with a malformed pair drops that pair and keeps the rest,
 * because the sender of a broken cookie is not the author of the application, and refusing to serve the page
 * over it hands them a worse error than ignoring it.
 */

import { MoteError } from '../err-code/index.js';

/** Attributes a written cookie may carry. Names follow `Set-Cookie`, lower-cased on the wire. */
export type CookieAttributes = {
  readonly domain?: string;
  readonly expires?: Date;
  readonly httpOnly?: boolean;
  /** Seconds until the cookie expires; `0` removes it. */
  readonly maxAge?: number;
  readonly partitioned?: boolean;
  /** Where the cookie is sent; `/` when the writer does not say, which is the usual intent. */
  readonly path?: string;
  readonly sameSite?: 'lax' | 'none' | 'strict' | (string & {});
  readonly secure?: boolean;
};

/** The cookie view a request handler is given (5). */
export type CookieStore = {
  /** Every cookie the request carried, plus the writes, as one plain object. */
  readonly all: Readonly<Record<string, string>>;
  /** A removal is a write with `Max-Age=0`; the request's own value stays readable for this handler. */
  delete(name: string, attributes?: CookieAttributes): void;
  /** The request's value, or the value written during this request — a loader reads what a middleware set. */
  get(name: string): string | undefined;
  has(name: string): boolean;
  set(name: string, value: string, attributes?: CookieAttributes): void;
};

export type CookieJar = {
  readonly cookies: CookieStore;
  /** Whether anything was written: an untouched request answers with no cookie header at all. */
  readonly dirty: boolean;
  /** The `Set-Cookie` texts, in the order they were written. */
  headers(): string[];
};

/** A cookie name is a token; a value is any US-ASCII but space, quotes, comma, semicolon, backslash. */
const NAME_RE = /^[!#$%&'*+\-.^_`|~0-9A-Za-z]+$/;

const VALUE_RE = /^[\x21\x23-\x2B\x2D-\x3A\x3C-\x5B\x5D-\x7E]*$/;

/**
 * The pairs of one `Cookie` header.
 *
 * Only the first `=` of a pair splits it, and a leading `$` marks an attribute a server once sent and a
 * client echoes back — neither is a cookie the application asked for.
 */
export function parseCookies(header: null | string | undefined): Map<string, string> {
  const out = new Map<string, string>();
  if (!header) {
    return out;
  }
  for (const part of header.split(';')) {
    const text = part.trim();
    if (text === '' || text.startsWith('$')) {
      continue;
    }
    const at = text.indexOf('=');
    if (at <= 0) {
      continue;
    }
    const name = text.slice(0, at).trim();
    const raw = text.slice(at + 1).trim();
    if (name === '') {
      continue;
    }
    let value = raw;
    if (value.startsWith('"') && value.endsWith('"') && value.length > 1) {
      value = value.slice(1, -1);
    }
    if (!out.has(name)) {
      out.set(name, value);
    }
  }
  return out;
}

/** One `Set-Cookie` text: `name=value; Path=/; HttpOnly`. */
export function serializeCookie(name: string, value: string, attributes: CookieAttributes = {}): string {
  if (!NAME_RE.test(name)) {
    throw new MoteError('E_COOKIE_INVALID', {
      cookie: name,
      detail: 'a cookie name must be a token without separators',
    });
  }
  if (!VALUE_RE.test(value)) {
    throw new MoteError('E_COOKIE_INVALID', {
      cookie: name,
      detail: `the value of "${name}" uses a character cookies do not allow`,
    });
  }
  const parts = [`${name}=${value}`];
  if (attributes.maxAge !== undefined) {
    parts.push(`Max-Age=${Math.trunc(attributes.maxAge)}`);
  }
  if (attributes.expires !== undefined) {
    parts.push(`Expires=${attributes.expires.toUTCString()}`);
  }
  if (attributes.domain !== undefined) {
    parts.push(`Domain=${attributes.domain}`);
  }
  parts.push(`Path=${attributes.path ?? '/'}`);
  if (attributes.secure) {
    parts.push('Secure');
  }
  if (attributes.httpOnly) {
    parts.push('HttpOnly');
  }
  if (attributes.sameSite !== undefined) {
    parts.push(`SameSite=${attributes.sameSite}`);
  }
  if (attributes.partitioned) {
    parts.push('Partitioned');
  }
  return parts.join('; ');
}

/**
 * The cookie view of one request: reads see the header and the writes, writes accumulate (6).
 *
 * `path` defaults to `/` rather than to the request's directory. The default a browser would apply is the
 * prefix of the current URL, which makes a cookie written by `/admin/edit` invisible on `/admin` — a trap
 * with no upside, since the writer who wants the narrower path names it.
 */
export function createCookieJar(header: null | string | undefined): CookieJar {
  const read = parseCookies(header);
  const writes = new Map<string, { line: string; removed: boolean; value: string }>();
  let count = 0;

  const store: CookieStore = {
    get all(): Readonly<Record<string, string>> {
      const out: Record<string, string> = {};
      for (const [name, value] of read) {
        // A name the request carried and this response removed is left out rather than written and deleted (6).
        if (writes.get(name)?.removed) {
          continue;
        }
        out[name] = value;
      }
      for (const [name, entry] of writes) {
        if (!entry.removed) {
          out[name] = entry.value;
        }
      }
      return out;
    },
    delete(name: string, attributes: CookieAttributes = {}): void {
      const { expires: _expires, maxAge: _maxAge, ...rest } = attributes;
      const removal = { ...rest, maxAge: 0 };
      writes.set(name, { line: serializeCookie(name, '', removal), removed: true, value: '' });
      count += 1;
    },
    get(name: string): string | undefined {
      const written = writes.get(name);
      if (written) {
        return written.removed ? undefined : written.value;
      }
      return read.get(name);
    },
    has(name: string): boolean {
      return store.get(name) !== undefined;
    },
    set(name: string, value: string, attributes: CookieAttributes = {}): void {
      // Serialized here and not at the response: an author learns about a bad value while the loader is still
      // running, where the request's error handling can still answer with the project's own 500 (6, 8.5).
      writes.set(name, { line: serializeCookie(name, value, attributes), removed: false, value });
      count += 1;
    },
  };

  return {
    cookies: store,
    get dirty(): boolean {
      return count > 0;
    },
    headers(): string[] {
      return [...writes.values()].map((entry) => entry.line);
    },
  };
}
