#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import jsoncParse from 'markdownlint-cli2/parsers/jsonc';

import { findPackageRoot } from './helpers/package-root.js';
import { resolvePkgBin } from './helpers/tool-bin.js';
import { isRecord, mergeLayers, renderVscodeJson } from './helpers/vscode-layer.js';

import type { JsonRecord, JsonValue } from './helpers/vscode-layer.js';

/** What a layer did: `merged` — written or already current — or `failed`, left exactly as the host keeps it. */
type LayerStatus = 'failed' | 'merged';

/** Directory to converge, for a caller that writes into a repository other than the current one. */
type SetupVscodeOptions = {
  directory?: string;
};

/**
 * The pairs the package keeps in step: the shared layer ships in `config/`, the host stores the result in
 * `.vscode/`. Host-specific settings the shared layer never mentions — a framework's formatter, a vendored
 * JSON schema — stay in that same file, which is why the file is generated rather than linked.
 */
const LAYERS = [
  { generated: '.vscode/extensions.json', shared: 'vscode.extensions.json' },
  { generated: '.vscode/settings.json', shared: 'vscode.settings.json' },
] as const;

/** One entry of `LAYERS`: the shared file in `config/` and the host file in `.vscode/` it converges. */
type Layer = (typeof LAYERS)[number];

const TAB_INDENT = '\t';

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
 * Hands the layer files to the repository's own formatter. `JSON.stringify` puts every list item on a line of
 * its own, while Biome folds a short list back into the line of its key, so a serialized file is the one thing
 * `pnpm lint` refuses. The command runs from `prepare` — on a clean checkout, where no `--fix` pass follows it —
 * and that is how a host's CI turns red on a file nobody edited. Files the merge left alone are formatted too:
 * a repository can carry a list broken across lines from before this pass existed, and re-serializing it to the
 * same text is not a reason to leave it unformatted.
 * @param hostRoot Directory Biome runs in, so the repository's own `biome.json` decides the layout.
 * @param relativeFiles Host-relative paths of the layer files.
 */
function formatLayerFiles(hostRoot: string, relativeFiles: string[]): void {
  const present = relativeFiles.filter((relative) => fs.existsSync(path.join(hostRoot, relative)));

  if (present.length === 0) {
    return;
  }

  const biomeBin = resolvePkgBin('@biomejs/biome', 'biome');

  if (!path.isAbsolute(biomeBin)) {
    console.warn(`skip format of ${present.length} generated file(s): biome is not installed here.`);
    return;
  }

  const sources = new Map<string, string>();

  for (const relative of present) {
    sources.set(relative, fs.readFileSync(path.join(hostRoot, relative), 'utf-8'));
  }

  const result = spawnSync(process.execPath, [biomeBin, 'format', '--write', ...present], {
    cwd: hostRoot,
    encoding: 'utf-8',
    stdio: ['ignore', 'ignore', 'pipe'],
  });

  if ((result.status ?? 1) !== 0) {
    console.warn(`generated files are left unformatted: ${result.stderr.trim()}`);
    return;
  }

  for (const relative of present) {
    if (fs.readFileSync(path.join(hostRoot, relative), 'utf-8') !== sources.get(relative)) {
      console.info(`formatted ${relative}`);
    }
  }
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
 * @param hostRoot Directory the command runs in.
 * @returns `failed` when the command refused to touch the file.
 */
function refreshLayer(layer: Layer, hostRoot: string): LayerStatus {
  const sharedLayer = readLayer(path.join(packageRoot, 'config', layer.shared));
  const target = path.join(hostRoot, layer.generated);

  if (sharedLayer === null) {
    console.error(`${layer.shared} is unreadable — the host file stays as it is.`);
    return 'failed';
  }

  const source = fs.existsSync(target) ? fs.readFileSync(target, 'utf-8') : null;
  const localLayer = source === null ? {} : readLayer(target);

  if (source !== null && localLayer === null) {
    console.error(`${layer.generated} does not parse — fix it by hand, nothing was written.`);
    return 'failed';
  }

  const rendered = renderVscodeJson(mergeLayers(sharedLayer, localLayer ?? {}), resolveIndent(source, hostRoot));

  if (rendered === source) {
    console.info(`skip ${layer.generated} (already current)`);
    return 'merged';
  }

  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, rendered);
  console.info(`wrote ${layer.generated}`);
  return 'merged';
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

/**
 * Converges the host's `.vscode/` files onto the layers the package ships, then hands those files to the
 * formatter of that repository, so a generated file never disagrees with the gate that reads it.
 * @param directory Host repository to write into, the working directory by default.
 * @returns `1` when a layer refused to merge, `0` otherwise.
 */
function setupVscode({ directory = process.cwd() }: SetupVscodeOptions = {}): number {
  let exitCode = 0;
  const targets: string[] = [];

  for (const layer of LAYERS) {
    // A file the command refused to merge is also a file it must not reformat: it does not parse.
    if (refreshLayer(layer, directory) === 'merged') {
      targets.push(layer.generated);
    } else {
      exitCode = 1;
    }
  }

  formatLayerFiles(directory, targets);

  return exitCode;
}

export { setupVscode };
