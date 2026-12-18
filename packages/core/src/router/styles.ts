/**
 * Styles a route needs (7).
 *
 * Two shapes and one writer of markup, and neither of them knows what CSS is: the build has already decided
 * which file belongs to which module and what marker its selectors carry (7.1). What is left is a document
 * question — of the sheets a matched chain uses, which ones go into `<head>` as text and which ones the
 * browser is pointed at (7.4).
 *
 * The split matters for the module graph: `src/vite` answers how a sheet is scoped, and this file answers how
 * a server writes one. A renderer never sees either — a component whose markup was compiled by the build
 * carries its marker in its own text (7.1).
 */

import type { ResolvedLevel } from './routes.js';

/** A stylesheet one level of a matched chain owns, and whether its component asked to be critical (7.4). */
export type RouteSheet = {
  /** `critical: true` on the component that renders this level (7.4). */
  readonly critical: boolean;
  readonly file: string;
  /** The level's id, so a caller can say which part of the chain asked for the sheet (5). */
  readonly level: string;
};

/**
 * One stylesheet, in the shape both a dev server and a build manifest produce (7.4).
 *
 * `css` is the text to inline when the caller has it; `url` is where the browser fetches it when it does not.
 * A sheet with neither is still worth naming — it is a chunk the client will pull in on its own, and
 * `prefetch` is the hint that says so.
 */
export type StyleTag = {
  /** The CSS text, when the caller read it: inlined instead of linked (7.4). */
  readonly css?: null | string;
  /** The module's stylesheet, root-relative — the identity sheets are deduplicated by (7.1). */
  readonly file: string;
  /** Inline in `<head>` rather than link (7.4). Default follows `css`. */
  readonly inline?: boolean;
  /** A `media` attribute for the link, for a sheet that should not block the first paint (7.4). */
  readonly media?: string;
  /** Where a linked sheet is fetched from: `/src/pages/blog/index.css` in dev, a hashed name in a build. */
  readonly url?: string;
};

const ESCAPED = new Map([
  ['"', '&quot;'],
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
]);

/**
 * The sheets a rendered chain owns (7.4).
 *
 * A level's own stylesheet comes from the table, because that is where the file convention wrote it; the
 * `critical` flag comes from the component, because only the author of the module knows whether the first
 * paint needs it. Outermost layout first, page last: the order a cascade is read in.
 */
export function collectRouteSheets(levels: readonly ResolvedLevel[]): RouteSheet[] {
  const out: RouteSheet[] = [];
  const seen = new Set<string>();
  for (const { component, level } of levels) {
    const file = level.style;
    if (!file || seen.has(file)) {
      continue;
    }
    seen.add(file);
    out.push({ critical: component.definition.critical === true, file, level: level.id });
  }
  return out;
}

function escapeAttr(text: string): string {
  return text.replaceAll(/[&<>"]/g, (ch) => ESCAPED.get(ch) ?? ch);
}

/**
 * CSS text made safe to sit inside a `<style>` element.
 *
 * `</` is what would end the element early, and `<\/` is the same two characters to a CSS string — the only
 * place a slash and a less-than can legitimately appear in a stylesheet. Everything else reaches the document
 * as the preprocessor wrote it.
 */
export function inlineCss(css: string): string {
  return css.replaceAll('</', '<\\/');
}

/**
 * The `<head>` markup for a run of stylesheets (7.4).
 *
 * One tag per file, in the order given: a page's sheet after its layout's, so a later rule still wins. A
 * sheet is inlined when it carries text and nothing said otherwise; a sheet with no text and no url is
 * dropped rather than written as an empty tag.
 */
export function renderStyleTags(sheets: readonly StyleTag[]): string {
  const byFile = new Map<string, StyleTag>();
  for (const sheet of sheets) {
    const earlier = byFile.get(sheet.file);
    // The first copy of a file wins its place; a later one that brought text to inline upgrades it (7.4).
    if (!earlier) {
      byFile.set(sheet.file, sheet);
    } else if (!earlier.css && sheet.css) {
      byFile.set(sheet.file, { ...earlier, css: sheet.css });
    }
  }
  const tags: string[] = [];
  for (const sheet of byFile.values()) {
    const css = sheet.css ?? null;
    // Asked to inline a sheet whose text never arrived is still a sheet the browser can fetch (7.4).
    if ((sheet.inline ?? css !== null) && css !== null) {
      tags.push(`<style>${inlineCss(css)}</style>`);
    } else if (sheet.url) {
      tags.push(
        `<link rel="stylesheet" href="${escapeAttr(sheet.url)}"${sheet.media ? ` media="${escapeAttr(sheet.media)}"` : ''}>`,
      );
    }
  }
  return tags.join('\n');
}
