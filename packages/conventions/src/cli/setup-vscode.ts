#!/usr/bin/env node

import fs from 'node:fs';
import path from 'node:path';
import jsoncParse from 'markdownlint-cli2/parsers/jsonc';

import { findPackageRoot } from './helpers/package-root.js';
import { isRecord, mergeLayers, renderVscodeJson } from './helpers/vscode-layer.js';

import type { JsonRecord, JsonValue } from './helpers/vscode-layer.js';

/**
 * The pairs the package keeps in step: the shared layer ships in `config/`, the host stores the result in
 * `.vscode/`. Host-specific settings the shared layer never mentions — a framework's formatter, a vendored
 * JSON schema — stay in that same file, which is why the file is generated rather than linked.
 */
const LAYERS = [
  { generated: '.vscode/extensions.json', shared: 'vscode.extensions.json' },
  { generated: '.vscode/settings.json', shared: 'vscode.settings.json' },
] as const;

const TAB_INDENT = '\t';
const cwd = process.cwd();

const packageRoot = findPackageRoot(import.meta.url);

/**
 * Reads the indentation the host file already uses, so the rewrite never reflows a repository that formats its
 * JSON differently. A file the generator writes for the first time gets a tab.
 * @param source Text of the host's file.
 */
function detectIndent(source: string): number | string {
  const secondLine = source.split(/\r?\n/)[1] ?? '';
  const matched = /^[ \t]+/.exec(secondLine)?.[0];
  return matched === undefined || matched.length === 0 ? TAB_INDENT : matched;
}

/**
 * Reads the indentation the repository asks its JSON files to use, which is what a file the generator writes
 * for the first time has to match — otherwise the fresh file is the one thing `pnpm lint` complains about.
 * @param hostRoot Directory the command runs in.
 */
function readEditorconfigIndent(hostRoot: string): number | string {
  const filePath = path.join(hostRoot, '.editorconfig');

  if (!fs.existsSync(filePath)) {
    return TAB_INDENT;
  }

  let isJsonSection = false;
  let style = '';
  let size = '';

  for (const line of fs.readFileSync(filePath, 'utf-8').split(/\r?\n/)) {
    const trimmed = line.trim();

    if (trimmed.startsWith('[')) {
      isJsonSection = trimmed === '[*]' || trimmed.includes('*.json');
      continue;
    }

    if (!isJsonSection || !trimmed.includes('=')) {
      continue;
    }

    const [key = '', value = ''] = trimmed.split('=');

    if (key.trim() === 'indent_style') {
      style = value.trim();
    } else if (key.trim() === 'indent_size') {
      size = value.trim();
    }
  }

  if (style === 'tab') {
    return TAB_INDENT;
  }

  const parsed = Number.parseInt(size, 10);
  return Number.isNaN(parsed) ? TAB_INDENT : ' '.repeat(parsed);
}

/**
 * Parses a settings layer, refusing anything that is not a JSON object.
 * @param filePath File to read.
 * @returns The parsed layer, `null` when the file cannot be read or holds something else.
 */
function readLayer(filePath: string): JsonRecord | null {
  let parsed: JsonValue;

  try {
    parsed = jsoncParse(fs.readFileSync(filePath, 'utf-8')) as JsonValue;
  } catch (error) {
    console.warn(`${filePath}: ${(error as Error).message}`);
    return null;
  }

  return isRecord(parsed) ? parsed : null;
}

/**
 * Converges one host file onto the shared layer: shared values win, the host's lists grow them, and the rest of
 * the file survives. An unreadable host file is left alone rather than overwritten.
 * @param layer Pair of paths to converge.
 */
function refreshLayer(layer: (typeof LAYERS)[number]): void {
  const sharedLayer = readLayer(path.join(packageRoot, 'config', layer.shared));

  if (sharedLayer === null) {
    console.error(`${layer.shared} is unreadable — the host file stays as it is.`);
    process.exitCode = 1;
    return;
  }

  const target = path.join(cwd, layer.generated);
  const source = fs.existsSync(target) ? fs.readFileSync(target, 'utf-8') : null;
  const localLayer = source === null ? {} : readLayer(target);

  if (source !== null && localLayer === null) {
    console.error(`${layer.generated} does not parse — fix it by hand, nothing was written.`);
    process.exitCode = 1;
    return;
  }

  const rendered = renderVscodeJson(mergeLayers(sharedLayer, localLayer ?? {}), resolveIndent(source, cwd));

  if (rendered === source) {
    console.info(`skip ${layer.generated} (already current)`);
    return;
  }

  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, rendered);
  console.info(`wrote ${layer.generated}`);
}

/**
 * Picks the indentation for a generated file: the one the host already uses when the file exists, otherwise the
 * one the repository's `.editorconfig` asks for.
 * @param source Text of the host's file, `null` when it has none yet.
 * @param hostRoot Directory the command runs in.
 */
function resolveIndent(source: null | string, hostRoot: string): number | string {
  return source === null ? readEditorconfigIndent(hostRoot) : detectIndent(source);
}

for (const layer of LAYERS) {
  refreshLayer(layer);
}
