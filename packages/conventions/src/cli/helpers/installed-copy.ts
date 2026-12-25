import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

import { createLogger } from './log.js';
import { readPackageJson } from './read-package-json.js';

/** Пакет, чья установленная копия держит общий контракт: конфиги, слои и `agents/RULES.md`. */
const CONVENTIONS_PACKAGE = '@mote-js/conventions';

/** Корень копии в репозитории хоста: у pnpm это симлинк на снапшот, который поставила установка. */
const COPY_DIR = path.join('node_modules', CONVENTIONS_PACKAGE);

/**
 * Команды, чей результат — производное от установленной копии: `AGENTS.md` склеивается из общего
 * `agents/RULES.md`, хук и редакторские файлы пишутся по общим слоям, `.nvmrc` берётся из `./nvmrc`.
 * Порядок произволен: команды пишут непересекающиеся файлы, а `setup-hooks` из них только печатает
 * совет по проводке, если хука в репозитории не было.
 */
const SETUP_COMMANDS = ['setup-agents', 'setup-hooks', 'setup-nvmrc', 'setup-vscode'];

const log = createLogger('refresh');
const warn = createLogger('refresh', 'warn');

/**
 * Замечает, что установка поставила другую копию пакета. Тот же номер — значит правки в общий контракт
 * не входили и перегонять файлы почём зря нечем: `setup-vscode` объединяет строковые списки, и лишний
 * прогон трогал бы то, до чего дело не доходило.
 * @param previous Версия копии до обновления зависимостей.
 * @param current Версия копии после установки.
 * @returns `true`, когда копия сменилась и есть чем её перегонять.
 */
function hasCopyChanged(previous: string | undefined, current: string | undefined): boolean {
  return current !== undefined && current !== previous;
}

/**
 * Версия копии, которая стоит в репозитории сейчас.
 * @param cwd Корень репозитория.
 * @returns Номер из манифеста копии, `undefined`, когда копии нет или её манифест не читается.
 */
function readInstalledVersion(cwd: string): string | undefined {
  const manifestPath = path.join(cwd, COPY_DIR, 'package.json');

  if (!fs.existsSync(manifestPath)) {
    return undefined;
  }

  try {
    return readPackageJson(manifestPath).version;
  } catch {
    return undefined;
  }
}

/**
 * Перегоняет производные файлы копией, которая стоит после установки. Отдельный процесс обязателен:
 * собственный корень пакета CLI определяет при старте, поэтому у запущенного `renew` текст
 * `agents/RULES.md` — той версии, на которой он начал работу, а не той, что поставила установка.
 * @param cwd Корень репозитория.
 * @param previous Версия копии до обновления зависимостей.
 * @returns Ничего; пишет производные файлы, только когда копия сменилась.
 */
function refreshGeneratedFiles(cwd: string, previous: string | undefined): void {
  const current = readInstalledVersion(cwd);

  if (!hasCopyChanged(previous, current)) {
    if (current === undefined) {
      log(`${CONVENTIONS_PACKAGE} is not installed, leaving derived files alone`);
    } else {
      log(`${CONVENTIONS_PACKAGE} ${current} unchanged, leaving derived files alone`);
    }

    return;
  }

  // Бинарь копии, а не свой собственный: вот он читает `agents/RULES.md` уже новой версии.
  const cliPath = path.join(cwd, COPY_DIR, 'dist', 'cli.js');

  if (!fs.existsSync(cliPath)) {
    warn(`${CONVENTIONS_PACKAGE} ${current} has no built CLI, run the build before the generators`);
    return;
  }

  log(`${CONVENTIONS_PACKAGE} ${previous ?? 'absent'} → ${current}: regenerating derived files`);

  for (const command of SETUP_COMMANDS) {
    execFileSync(process.execPath, [cliPath, command], { cwd, stdio: 'inherit' });
  }
}

export { hasCopyChanged, readInstalledVersion, refreshGeneratedFiles };
