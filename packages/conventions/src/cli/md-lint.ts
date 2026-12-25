#!/usr/bin/env node

import fs from 'node:fs';
import { resolve } from 'node:path';
import { main } from 'markdownlint-cli2';
import jsoncParse from 'markdownlint-cli2/parsers/jsonc';

import { createLogger } from './helpers/log.js';
import { findPackageRoot } from './helpers/package-root.js';

/** Where to lint and any extra markdownlint-cli2 arguments the caller appended. */
type LintMarkdownOptions = {
  directory: string;
  extraArgs?: string[];
  /** Paths to lint instead of the tree: a hook fixes the files its commit carries and nothing else. */
  files?: string[];
};

/** The one property of a markdownlint-cli2 options file this wrapper reads. */
type MarkdownlintOptionsFile = {
  ignores?: string[];
};

const error = createLogger('md-lint', 'error');
const log = createLogger('md-lint');

const pkgRoot = findPackageRoot(import.meta.url);
const shippedConfig = resolve(pkgRoot, 'markdownlint.jsonc');

/**
 * The shipped exemptions re-emitted as `#` arguments. markdownlint-cli2 merges a host repository's own
 * options file over `--config` by replacing `ignores` outright, so baseline exemptions hold only on the
 * command line, where nothing overrides them.
 * @returns One `#`-prefixed glob per configured exemption.
 */
function readShippedIgnores(): string[] {
  const parsed = jsoncParse(fs.readFileSync(shippedConfig, 'utf8')) as MarkdownlintOptionsFile | null;
  return (parsed?.ignores ?? []).map((glob) => `#${glob}`);
}

/**
 * Assembles the markdownlint-cli2 argv: the file list first, then the negations, then the config and the
 * caller's flags, so a flag never reads as a glob and a glob never lands after an option value.
 * @param options Explicit paths and extra CLI arguments.
 * @returns One entry per glob, negation, flag and value.
 */
function buildMarkdownArgv({ extraArgs, files }: { extraArgs: string[]; files: string[] }): string[] {
  return [
    ...(files.length > 0 ? files : ['**/*.md']),
    '#node_modules',
    '#packages/**/node_modules',
    ...readShippedIgnores(),
    '--config',
    shippedConfig,
    ...extraArgs,
  ];
}

/**
 * Runs markdownlint-cli2 over the repository. The shipped config is the base; a host
 * `.markdownlint-cli2.jsonc` needs no wiring here, the tool discovers it and overrides rule by rule.
 * This module never starts the pass itself: the CLI bundles it into `dist/cli.js`, where `import.meta.main`
 * answers for the whole bundle rather than for the module, so a self-run here would fire on every
 * subcommand that imports the helper — `lint` above all, and it would fire before ESLint had a chance to
 * rewrite a fence. The `md-lint` subcommand calls this function from `entry.ts` instead.
 * @param options Repository to lint, the paths to restrict the pass to and extra CLI arguments.
 * @returns The process exit code markdownlint would have reported.
 */
function lintMarkdown({ directory, extraArgs = [], files = [] }: LintMarkdownOptions): Promise<number> {
  return main({
    argv: buildMarkdownArgv({ extraArgs, files }),
    directory,
    logError: error,
    logMessage: log,
  });
}

export { buildMarkdownArgv, lintMarkdown };
