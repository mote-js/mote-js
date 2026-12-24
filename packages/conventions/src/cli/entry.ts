const [nodePath = '', scriptPath = ''] = process.argv;
const [, , subcommand, ...rest] = process.argv;

if (!subcommand || subcommand === 'help' || subcommand === '--help') {
  console.info(`Usage: conventions <subcommand> [options]

Subcommands:
  build-pages    Build the GitHub Pages source into site/ from the host manifest
  lint           ESLint, Stylelint, Markdown, Biome, typecheck
  publish        Preview the publish gate: what the next push ships, local specs refused
  renew          Refresh dependencies and tooling pins
  md-lint        Markdownlint only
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
  process.argv = [nodePath, scriptPath, ...rest];
  await import('./md-lint.js');
} else if (subcommand === 'setup-agents') {
  await import('./setup-agents.js');
} else if (subcommand === 'setup-hooks') {
  await import('./setup-hooks.js');
} else if (subcommand === 'setup-nvmrc') {
  await import('./setup-nvmrc.js');
} else if (subcommand === 'setup-vscode') {
  await import('./setup-vscode.js');
} else {
  console.error(`Unknown subcommand: ${subcommand}`);
  process.exit(1);
}
