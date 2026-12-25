/**
 * Critical CSS for one document (7.4).
 *
 * The route answer from `renderRoute` names the stylesheets a page needs; this file decides what goes into
 * `<head>` as text and what the browser is pointed at, and writes the markup. It is a build-side module on
 * purpose: only a build or a dev server can say where a stylesheet's text lives — disk in dev (7.4), a
 * manifest entry after `vite build` (step 8) — and a server should not have to guess.
 *
 * The collector is a function over an injected reader rather than a filesystem call, so the same three rules
 * of 7.4 are what a test, a dev middleware and a static export all run:
 *
 * 1. the sheets of the route being rendered,
 * 2. the sheets the project marked `.critical.css`, which every document carries inlined (7.2, 7.4),
 * 3. everything else as a `<link>`.
 */

import { readFileSync } from 'node:fs';
import path from 'node:path';

import { renderStyleTags } from '../router/index.js';
import { scopeCss } from './styles.js';

import type { RouteSheet, StyleTag } from '../router/index.js';
import type { ScopeIndex } from './styles.js';

/** What a caller may already know about a sheet, once its file name is taken out (7.4). */
type InputTag = {
  critical?: boolean;
  css?: null | string;
  file: string;
  inline?: boolean;
  url?: string;
};

export type StyleCollector = {
  /** `<head>` markup for one route's sheets, in cascade order (7.4). */
  (sheets: readonly StyleInput[]): Promise<string>;
  /** The same sheets as tags, for a caller that assembles the document itself (5). */
  tags(sheets: readonly StyleInput[]): Promise<StyleTag[]>;
};

export type StyleCollectorOptions = {
  /** Sheets every document carries inlined whatever the route asked for — the project's `*.critical.css` (7.2, 7.4). */
  critical?: readonly StyleInput[];
  /** Inline the route's sheets rather than link them. Default: on when a reader was given. */
  inline?: boolean;
  /**
   * The CSS text of one sheet, root-relative (7.4).
   *
   * Without a reader nothing can be inlined and every sheet becomes a `<link>` — which is the right answer in
   * dev, where Vite serves the file and the first paint has the stylesheet anyway.
   */
  read?: (file: string) => null | Promise<null | string> | string;
  /** Where a linked sheet is fetched from (7.4). Default: the file with a leading slash, the dev url. */
  url?: (file: string) => string;
};

/** A sheet the caller names: a file, a route's sheet, or a tag with text already in hand. */
export type StyleInput = RouteSheet | string | StyleTag;

/**
 * A collector bound to one environment (7.4).
 *
 * Critical sheets come first so a route's own rule wins the cascade, and a route's chain is walked outermost
 * layout first for the same reason. A sheet named twice arrives once, which is what 7.4 asks of a component
 * used on more than one page: one file, one tag.
 */
export function createStyleCollector(options: StyleCollectorOptions = {}): StyleCollector {
  const url = options.url ?? ((file: string) => `/${file}`);
  // A reader is what makes inlining possible at all, so its absence decides the default (7.4).
  const isInline = options.inline ?? options.read !== undefined;

  async function tags(sheets: readonly StyleInput[]): Promise<StyleTag[]> {
    const out: StyleTag[] = [];
    for (const input of options.critical ?? []) {
      out.push(await tagOf(input, true));
    }
    for (const input of sheets) {
      out.push(await tagOf(input, false));
    }
    return out;
  }

  async function tagOf(input: StyleInput, isCritical: boolean): Promise<StyleTag> {
    const base = normalize(input);
    const sheet: StyleTag = { ...base, url: base.url ?? url(base.file) };
    // Three voices decide: the caller's own `inline`, a sheet the project named `.critical.css` (7.4), and a
    // component that said `critical: true` — the module knows its own first paint better than the build does.
    const shouldInline = sheet.inline ?? (isCritical || base.critical === true || isInline);
    const css = sheet.css ?? (shouldInline && options.read ? await options.read(sheet.file) : null);
    return { ...sheet, css: css ?? null, inline: shouldInline };
  }

  const collect = async (sheets: readonly StyleInput[]): Promise<string> => renderStyleTags(await tags(sheets));
  return Object.assign(collect, { tags });
}

/**
 * A reader that goes to disk and scopes what it finds (7.4).
 *
 * This is the dev and static-export answer to "where does the CSS text come from": the file the sheet names,
 * run through the same transform the plugin applied (7.1). What it does not do is run the project's own
 * PostCSS plugins — autoprefixing inlined critical CSS would need the resolved config, and the linked copy of
 * the same sheet carries that (7.3).
 *
 * A sheet names its file relative to the project root, and a leading `/` there is the url form's prefix, not a
 * filesystem root — an absolute path is not what this reader looks for.
 */
export function createStyleReader(options: { root: string; scopes: ScopeIndex }): (file: string) => null | string {
  return (file: string) => {
    const bare = file.replace(/^\//, '');
    let text: string;
    try {
      text = readFileSync(path.resolve(options.root, bare), 'utf8');
    } catch {
      return null;
    }
    const scope = options.scopes.of(bare);
    return scope === null ? text : scopeCss(text, scope, { file: bare });
  };
}

/** The file a sheet names, without the leading slash its url form carries (7.1). */
function normalize(input: StyleInput): InputTag {
  // A sheet arrives as a file, as a file with a critical level, or as the tag it already is (7.1).
  let tag: InputTag;
  if (typeof input === 'string') {
    tag = { file: input };
  } else if ('level' in input) {
    tag = { critical: input.critical, file: input.file };
  } else {
    tag = input;
  }
  return { ...tag, file: tag.file.replace(/^\//, '') };
}
