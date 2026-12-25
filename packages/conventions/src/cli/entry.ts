import { resolve } from 'node:path';

const [nodePath = '', scriptPath = ''] = process.argv;
const [, , subcommand, ...rest] = process.argv;

if (!subcommand || subcommand === 'help' || subcommand === '--help') {
  console.info(`Usage: conventions <subcommand> [options]

Subcommands:
  build-pages    Build the GitHub Pages source into site/ from the host manifest
  lint           ESLint, Stylelint, Markdown, Biome, paths, typecheck
  publish        Preview the publish gate: what the next push ships, local specs refused
  renew          Refresh dependencies and tooling pins
  md-lint        Markdownlint only
  path-lint      Module specifier resolution only
  setup-agents   Merge agents/RULES.md into AGENTS.md
  setup-hooks    Scaffold husky pre-commit + nano-staged config
  setup-nvmrc    Write the shared Node pin into the host .nvmrc
  setup-vscode   Converge .vscode settings and extension recommendations onto the shared layer
`);
  process.exit(subcommand ? 0 : 1);
}

if (subcommand === 'build-pages') {
  process.argv = [nodePath, scriptPath, ...rest];
  await import('./build-pages.js');
} else if (subcommand === 'lint') {
  process.argv = [nodePath, scriptPath, ...rest];
  await import('./lint-cmd.js');
} else if (subcommand === 'publish') {
  process.argv = [nodePath, scriptPath, ...rest];
  await import('./publish-cmd.js');
} else if (subcommand === 'renew') {
  process.argv = [nodePath, scriptPath, ...rest];
  await import('./renew-cmd.js');
} else if (subcommand === 'md-lint') {
  // Аргументы передаются вызовом, а не через `process.argv`: `md-lint.ts` — модуль, который сборка
  // кладёт в тот же `dist/cli.js`, и его самостоятельный запуск сработал бы на каждом подкоманде.
  const { lintMarkdown } = await import('./md-lint.js');
  process.exitCode = await lintMarkdown({ directory: process.cwd(), extraArgs: rest });
} else if (subcommand === 'path-lint') {
  const { lintModulePaths } = await import('./paths-lint.js');
  process.exitCode = await lintModulePaths({ directory: rest[0] ? resolve(rest[0]) : process.cwd() });
} else if (subcommand === 'setup-agents') {
  await import('./setup-agents.js');
} else if (subcommand === 'setup-hooks') {
  await import('./setup-hooks.js');
} else if (subcommand === 'setup-nvmrc') {
  await import('./setup-nvmrc.js');
} else if (subcommand === 'setup-vscode') {
  // Модуль больше не исполняется при импорте: команда пишет в переданный каталог и после записи прогоняет
  // файлы через форматтер хоста — так сгенерированный файл не расходится с гейтом, который его читает.
  const { setupVscode } = await import('./setup-vscode.js');
  process.exitCode = setupVscode({ directory: rest[0] ? resolve(rest[0]) : process.cwd() });
} else {
  console.error(`Unknown subcommand: ${subcommand}`);
  process.exit(1);
}
