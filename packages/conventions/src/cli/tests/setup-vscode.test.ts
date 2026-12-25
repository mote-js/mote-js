import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';

import { resolvePkgBin } from '../helpers/tool-bin.js';
import { renderVscodeJson } from '../helpers/vscode-layer.js';
import { setupVscode } from '../setup-vscode.js';

import type { JsonRecord } from '../helpers/vscode-layer.js';

/** Standalone formatter config for the scratch host: the layout question, not the shipped rule layer. */
const BIOME_CONFIG =
  '{\n\t"formatter": {\n\t\t"enabled": true,\n\t\t"indentStyle": "tab",\n\t\t"lineWidth": 120\n\t}\n}\n';

/** The folded list the formatter wants, as it appears in a host file indented with one tab. */
const FOLDED_VALIDATE = '\t"eslint.validate": ["javascript", "javascriptreact", "typescript", "typescriptreact"],';

/** Host trees the cases wrote into, removed once the suite is through. */
const roots: string[] = [];

/**
 * Asks the repository's own formatter whether a file agrees with the layout it would write.
 * @param root Host directory, so the scratch `biome.json` is the one discovered.
 * @param relative Path inside it.
 * @returns Biome's exit status: `0` when the file is already formatted.
 */
function formatStatus(root: string, relative: string): number {
  const result = spawnSync(process.execPath, [resolvePkgBin('@biomejs/biome', 'biome'), 'format', relative], {
    cwd: root,
    encoding: 'utf-8',
    stdio: ['ignore', 'ignore', 'ignore'],
  });

  return result.status ?? 1;
}

/**
 * Builds a host directory holding nothing but the formatter config and the files a repository already keeps.
 * @param files Contents to write, keyed by path inside the host.
 * @returns Absolute path of the host directory.
 */
function makeHost(files: Record<string, string> = {}): string {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'conventions-vscode-'));
  fs.writeFileSync(path.join(root, 'biome.json'), BIOME_CONFIG);

  for (const [relative, source] of Object.entries(files)) {
    const file = path.join(root, relative);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, source, 'utf8');
  }

  roots.push(root);
  return root;
}

/**
 * Reads a file of the scratch host.
 * @param root Host directory.
 * @param relative Path inside it.
 */
function readHostFile(root: string, relative: string): string {
  return fs.readFileSync(path.join(root, relative), 'utf8');
}

/**
 * Reads a layer the package ships, so a case can rebuild the text an older generator wrote.
 * @param name File inside `config/`.
 */
function readPackageConfig(name: string): string {
  return fs.readFileSync(path.resolve(import.meta.dirname, '../../../config', name), 'utf8');
}

describe('setupVscode', () => {
  it('leaves every generated file formatted the way the host formatter reads it', () => {
    const root = makeHost();

    expect(setupVscode({ directory: root })).toBe(0);

    // A list Biome fits inside the key's line must not stay one item per line: the serializer writes it
    // expanded, and a clean checkout runs no `--fix` pass after `prepare` to fold it back.
    expect(readHostFile(root, '.vscode/settings.json')).toMatch(/"eslint\.validate": \[[^\n]*],/);
    expect(formatStatus(root, '.vscode/settings.json')).toBe(0);
    expect(formatStatus(root, '.vscode/extensions.json')).toBe(0);
  });

  it('keeps a list too long for one line broken across lines', () => {
    const root = makeHost();

    setupVscode({ directory: root });

    // The fold is a width rule, not a preference: the recommendations grow past the line budget, so the
    // formatter wants them exactly where the serializer put them.
    expect(readHostFile(root, '.vscode/extensions.json')).toMatch(/"recommendations": \[\n/);
  });

  it('rewrites a host file that only disagrees in layout without moving it off the formatter', () => {
    const expanded = [
      '{',
      '\t"eslint.validate": [',
      '\t\t"javascript",',
      '\t\t"javascriptreact",',
      '\t\t"typescript",',
      '\t\t"typescriptreact"',
      '\t],',
      '\t"prettier.enable": false',
      '}',
      '',
    ].join('\n');
    const root = makeHost({ '.vscode/settings.json': expanded });

    setupVscode({ directory: root });

    const settings = readHostFile(root, '.vscode/settings.json');
    expect(settings).not.toBe(expanded);
    expect(settings).toContain(FOLDED_VALIDATE);
    expect(formatStatus(root, '.vscode/settings.json')).toBe(0);
  });

  it('folds a host file the merge leaves alone but the formatter would not', () => {
    // The shape a repository carries from before this pass existed: exactly what the serializer writes, so the
    // merge reports it current — while the repository's own formatter wants the short list on the key's line.
    const shared = JSON.parse(readPackageConfig('vscode.settings.json')) as JsonRecord;
    const stale = renderVscodeJson(shared, '\t');
    const root = makeHost({ '.vscode/settings.json': stale });

    expect(setupVscode({ directory: root })).toBe(0);

    const settings = readHostFile(root, '.vscode/settings.json');
    expect(settings).not.toBe(stale);
    expect(settings).toContain(FOLDED_VALIDATE);
    expect(formatStatus(root, '.vscode/settings.json')).toBe(0);
  });

  it('is a no-op on a file the repository already carries, so CI sees no diff after install', () => {
    const root = makeHost();
    setupVscode({ directory: root });

    const settings = readHostFile(root, '.vscode/settings.json');
    const extensions = readHostFile(root, '.vscode/extensions.json');

    expect(setupVscode({ directory: root })).toBe(0);

    expect(readHostFile(root, '.vscode/settings.json')).toBe(settings);
    expect(readHostFile(root, '.vscode/extensions.json')).toBe(extensions);
  });

  it('keeps the host settings the shared layer never names, folded as well', () => {
    const host = ['{', '\t"editor.tabSize": 4,', '\t"eslint.validate": [', '\t\t"svelte"', '\t]', '}', ''].join('\n');
    const root = makeHost({ '.vscode/settings.json': host });

    setupVscode({ directory: root });

    const settings = readHostFile(root, '.vscode/settings.json');
    expect(settings).toContain('"editor.tabSize": 4');
    // String lists grow instead of forking: the host's language joins the shared ones.
    expect(settings).toMatch(/"eslint\.validate": \["javascript",[^\n]*"svelte"],/);
    expect(formatStatus(root, '.vscode/settings.json')).toBe(0);
  });
});

afterAll(() => {
  for (const root of roots) {
    fs.rmSync(root, { force: true, recursive: true });
  }
});
