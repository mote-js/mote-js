import fs from 'node:fs';
import path from 'node:path';

import { readPackageJson } from './helpers/read-package-json.js';

/** Каталог хоста, когда команда обслуживает репозиторий не из текущей директории. */
type SetupHooksOptions = {
  directory?: string;
};

/** Конфиг nano-staged хоста: пишется один раз, дальше хост правит его сам. */
const CONFIG_PATH = 'nano-staged.js';

/** Каталог хуков husky: его наличие опознаёт репозиторий, который хуки уже завёл. */
const HOOK_DIR = '.husky';

/** Файл хука, который команда создаёт и сводит на актуальную форму. */
const HOOK_PATH = `${HOOK_DIR}/pre-commit`;

/** Пакет в `devDependencies` корня — объявление, что хуки репозиторию нужны. */
const HUSKY_PACKAGE = 'husky';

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

/**
 * Строка вызова из хука прежних выпусков: `npx` при промахе мимо собственного резолва уходит с кодом 0
 * и пустым выводом, не запустив бинарь, — коммит проходит без линтинга, будто гейт зелёный.
 */
const OUTDATED_PRE_COMMIT_COMMAND = 'npx nano-staged';

/**
 * Хук husky v9: тело файла — просто команда, shebang не нужен. Заглушка husky подставляет
 * `node_modules/.bin` в `PATH` до запуска тела, поэтому голого имени бинаря достаточно.
 */
const PRE_COMMIT_COMMAND = 'nano-staged';

const PRE_COMMIT_HOOK = `${PRE_COMMIT_COMMAND}\n`;

/**
 * Меняет сгенерированную прежде строку вызова на актуальную, оставляя остальное слово в слово.
 * Отличает именно строка-вызов: хост дописал к хуку комментарий — это метаданные файла, а не задача,
 * и они сохраняются. Составная строка (`npx nano-staged && pnpm run typecheck`) и любая соседняя
 * команда остаются хостовыми: команда не угадывает, что делать с чужими задачами.
 * @param contents Содержимое хука хоста.
 * @returns Сведённое содержимое либо `null`, когда файл написан репозиторием.
 */
function convergeHookCall(contents: string): null | string {
  const lines = contents.split('\n');
  const commands = lines.filter((line) => line.trim() !== '' && !line.trim().startsWith('#'));

  if (commands.length !== 1 || commands[0]?.trim() !== OUTDATED_PRE_COMMIT_COMMAND) {
    return null;
  }

  return lines.map((line) => (line.trim() === OUTDATED_PRE_COMMIT_COMMAND ? PRE_COMMIT_COMMAND : line)).join('\n');
}

/**
 * Отличает репозиторий, где хук нужен, от того, где его нет и не предвидится: `prepare` вызывает команду
 * на каждом install, и без такой проверки она заводила бы `.husky/pre-commit` в проекте, который husky
 * не подключал. Сигналов два — `husky` в `devDependencies` манифеста и уже существующий каталог хуков;
 * второй держит репозиторий, где зависимости объявлены не в корне, а выше по воркспейсу.
 * @param hostRoot Каталог хоста.
 * @returns `true`, когда хост объявил husky или уже держит `.husky/`.
 */
function hasHusky(hostRoot: string): boolean {
  if (fs.existsSync(path.join(hostRoot, HOOK_DIR))) {
    return true;
  }

  const manifestPath = path.join(hostRoot, 'package.json');

  if (!fs.existsSync(manifestPath)) {
    return false;
  }

  return HUSKY_PACKAGE in (readPackageJson(manifestPath).devDependencies ?? {});
}

/**
 * Читает файл хоста, приводя окончания строк к LF: checkout на CRLF не должен мешать опознать
 * сгенерированную прежде форму.
 * @param hostRoot Каталог хоста.
 * @param relative Путь внутри хоста.
 * @returns Содержимое файла либо `null`, когда файла нет.
 */
function readNormalized(hostRoot: string, relative: string): null | string {
  const target = path.join(hostRoot, relative);

  return fs.existsSync(target) ? fs.readFileSync(target, 'utf8').replaceAll('\r\n', '\n') : null;
}

/**
 * Ставит хук pre-commit: отсутствующий файл создаёт, форму прежнего выпуска заменяет, а правку хоста
 * оставляет как есть — подстановку `node_modules/.bin` в хуке никто, кроме husky, не отменял.
 * @param hostRoot Каталог хоста.
 * @param current Содержимое хука, прочитанное вызывающей стороной, либо `null`, когда файла нет.
 */
function scaffoldHook(hostRoot: string, current: null | string): void {
  if (current === null) {
    writeFile(hostRoot, HOOK_PATH, PRE_COMMIT_HOOK, `wrote ${HOOK_PATH}`);
    return;
  }

  const converged = convergeHookCall(current);

  if (converged === null) {
    console.info(`skip ${HOOK_PATH} (already present)`);
    return;
  }

  writeFile(
    hostRoot,
    HOOK_PATH,
    converged.endsWith('\n') ? converged : `${converged}\n`,
    `updated ${HOOK_PATH} (it held the generated ${OUTDATED_PRE_COMMIT_COMMAND} call)`,
  );
}

/**
 * Сводит хук husky и конфиг nano-staged в каталоге хоста; репозиторий без husky пропускается целиком.
 * @param directory Каталог репозитория, по умолчанию — текущий.
 * @returns `0`: пропущенная правка хоста — не отказ, команда никогда не ломает коммит хоста.
 */
function setupHooks({ directory = process.cwd() }: SetupHooksOptions = {}): number {
  if (!hasHusky(directory)) {
    console.info(`skip hooks (${HUSKY_PACKAGE} is not a devDependency and ${HOOK_DIR}/ is absent)`);
    return 0;
  }

  const hookContents = readNormalized(directory, HOOK_PATH);

  // Проводка husky нужна там, где хука ещё не было: если файл на месте, `prepare` с `husky` в репозитории
  // уже стоит, и повторный запуск команды не должен печатать инструкцию на каждом install.
  const isHookMissing = hookContents === null;

  scaffoldHook(directory, hookContents);
  writeIfMissing(directory, CONFIG_PATH, NANO_STAGED_CONFIG);

  if (!isHookMissing) {
    return 0;
  }

  console.info(
    [
      '',
      'Git hooks scaffolded. Wire husky into install so `.husky/` becomes active:',
      '  1. devDependencies of the workspace root: add "husky" and "nano-staged"',
      '  2. scripts.prepare: "husky"',
      '  3. run package manager install once to create `.husky/_`',
      '',
      'The hook names the binary bare, and Git runs it from the top of the worktree, so `nano-staged`',
      'has to be a dependency of the root manifest — one nested on a workspace package puts its bin in',
      'that package only.',
    ].join('\n'),
  );

  return 0;
}

/**
 * Создаёт файл вместе с его каталогом.
 * @param hostRoot Каталог хоста.
 * @param relative Путь внутри хоста.
 * @param contents Содержимое файла.
 * @param report Строка отчёта — глаглом `wrote` для нового файла, `updated` для заменённого.
 */
function writeFile(hostRoot: string, relative: string, contents: string, report: string): void {
  const target = path.join(hostRoot, relative);

  fs.mkdirSync(path.dirname(target), { recursive: true });
  fs.writeFileSync(target, contents);
  console.info(report);
}

/**
 * Записывает файл, только если его ещё нет, чтобы не затирать правки хоста.
 * @param hostRoot Каталог хоста.
 * @param relative Путь внутри хоста.
 * @param contents Содержимое файла.
 */
function writeIfMissing(hostRoot: string, relative: string, contents: string): void {
  if (readNormalized(hostRoot, relative) !== null) {
    console.info(`skip ${relative} (already present)`);
    return;
  }

  writeFile(hostRoot, relative, contents, `wrote ${relative}`);
}

export { setupHooks };
