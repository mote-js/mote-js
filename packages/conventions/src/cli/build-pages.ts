#!/usr/bin/env node

// The GitHub Pages source is generated, not hand-written: the front matter and the copied changelog come from
// the host manifest, so `site/` stays reproducible and a repository carries no build script of its own. The
// bundle owns `dist/`, which is why the site source cannot share it.

import fs from 'node:fs';
import path from 'node:path';

import { renderFrontMatter } from './helpers/pages-config.js';
import { readPackageJson } from './helpers/read-package-json.js';
import { isRecord } from './helpers/record.js';

const DEFAULT_THEME = 'jekyll-theme-cayman';

const args = process.argv.slice(2);
const cwd = process.cwd();

/**
 * Reads a `--name value` pair from the arguments of the sub-command.
 * @param name Flag name without the leading dashes.
 * @returns The value, or `undefined` when the flag is absent or its place is taken by another flag.
 */
function readFlag(name: string): string | undefined {
  const index = args.indexOf(`--${name}`);
  const value = index === -1 ? undefined : args[index + 1];

  return value === undefined || value.startsWith('--') ? undefined : value;
}

/**
 * Reads one string field of a settings block, treating an empty value as absent.
 * @param settings Parsed manifest or its `site` block.
 * @param key Field to read.
 * @returns The string the host declared, otherwise `undefined`.
 */
function readString(settings: Record<string, unknown>, key: string): string | undefined {
  const value = settings[key];
  return typeof value === 'string' && value !== '' ? value : undefined;
}

/**
 * Writes the Pages source: front matter from the manifest's `site` block (falling back to `name` and
 * `description`), the README as the page body and the changelog beside it.
 */
function buildPages(): void {
  const manifestPath = path.join(cwd, 'package.json');

  if (!fs.existsSync(manifestPath)) {
    console.error(`package.json is missing in ${cwd} — nothing was built.`);
    process.exit(1);
  }

  const readmePath = path.join(cwd, 'README.md');

  if (!fs.existsSync(readmePath)) {
    console.error('README.md is missing — the Pages site has no body.');
    process.exit(1);
  }

  const manifest = readPackageJson(manifestPath);
  const settings = isRecord(manifest.site) ? manifest.site : {};
  const changelogPath = path.join(cwd, 'CHANGELOG.md');
  const outDir = path.join(cwd, readFlag('out') ?? 'site');
  const frontMatter = renderFrontMatter({
    description:
      readFlag('description') ?? readString(settings, 'description') ?? readString(manifest, 'description') ?? '',
    theme: readFlag('theme') ?? readString(settings, 'theme') ?? DEFAULT_THEME,
    title:
      readFlag('title') ??
      readString(settings, 'title') ??
      readString(manifest, 'name') ??
      path.basename(path.resolve(cwd)),
  });

  fs.mkdirSync(outDir, { recursive: true });
  fs.writeFileSync(path.join(outDir, '_config.yml'), frontMatter);
  fs.writeFileSync(path.join(outDir, 'index.md'), `---\n${frontMatter}---\n\n${fs.readFileSync(readmePath, 'utf-8')}`);

  if (fs.existsSync(changelogPath)) {
    fs.copyFileSync(changelogPath, path.join(outDir, 'CHANGELOG.md'));
  } else {
    console.info('skip CHANGELOG.md (not present)');
  }

  console.info(`built pages into ${path.relative(cwd, outDir) || '.'}`);
}

buildPages();
