import fs from 'node:fs';
import path from 'node:path';

/**
 * Пресет nano-staged: общий набор линтеров стека `@mote-js/conventions`.
 * Хост может перезаписать файл после генерации — CLI пишет его только при отсутствии.
 */
const NANO_STAGED_PRESET = `/** @type {import('nano-staged').Configuration} */
export default {
	'*.{js,ts}': ['eslint --fix', 'stylelint --fix', 'biome check --write'],
	'*.css': ['stylelint --fix', 'biome check --write'],
	'*.json': ['biome check --write'],
};
`;

/** Хук husky v9: тело файла — просто команда, shebang не нужен. */
const PRE_COMMIT_HOOK = 'npx nano-staged\n';

const cwd = process.cwd();

/**
 * Записывает файл, только если его ещё нет, чтобы не затирать правки хоста.
 * @param relPath Путь относительно корня хоста.
 * @param contents Содержимое файла.
 */
function writeIfMissing(relPath: string, contents: string): void {
  const target = path.join(cwd, relPath);

  if (fs.existsSync(target)) {
    console.info(`skip ${relPath} (already present)`);
    return;
  }

  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
  console.info(`wrote ${relPath}`);
}

writeIfMissing('.husky/pre-commit', PRE_COMMIT_HOOK);
writeIfMissing('nano-staged.js', NANO_STAGED_PRESET);

console.info(
  [
    '',
    'Git hooks scaffolded. Wire husky into install so `.husky/` becomes active:',
    '  1. devDependencies: add "husky" and "nano-staged"',
    '  2. scripts.prepare: "husky"',
    '  3. run package manager install once to create `.husky/_`',
  ].join('\n'),
);
