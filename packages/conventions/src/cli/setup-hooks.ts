import fs from 'node:fs';
import path from 'node:path';

/**
 * Конфиг хоста nano-staged: общий пресет приходит из экспорта `./nanostaged`, хост дописывает своё.
 * CLI пишет его только при отсутствии — хост может расширить список глобов после генерации.
 */
const NANO_STAGED_CONFIG = `import { NANO_STAGED_PRESET } from '@mote-js/conventions/nanostaged';

/** @type {import('nano-staged').Configuration} */
export default {
	...NANO_STAGED_PRESET,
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
writeIfMissing('nano-staged.js', NANO_STAGED_CONFIG);

console.info(
  [
    '',
    'Git hooks scaffolded. Wire husky into install so `.husky/` becomes active:',
    '  1. devDependencies: add "husky" and "nano-staged"',
    '  2. scripts.prepare: "husky"',
    '  3. run package manager install once to create `.husky/_`',
  ].join('\n'),
);
