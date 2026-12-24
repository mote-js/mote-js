#!/usr/bin/env node

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import path from 'node:path';

const CLI_PATH = path.resolve(import.meta.dirname, '../../packages/conventions/dist/cli.js');
// `AGENTS.md` — артефакт: `conventions setup-agents` склеивает общий `packages/conventions/agents/RULES.md`
// с местным `agents/RULES.md`. Вызов живёт в `prepare`, а там checkout бывает и чистым — без собранного
// CLI. Пропуск в таком случае норма (сборка ещё не началась), а не ошибка; `pnpm agents` требует
// обратного через `--strict`, чтобы молча не вернуть устаревший файл.
const STRICT_FLAG = '--strict';

const isStrict = process.argv.includes(STRICT_FLAG);
const skipMessage = `AGENTS.md was not regenerated: ${CLI_PATH} is missing — run \`pnpm build\` first.`;

if (!existsSync(CLI_PATH)) {
  if (isStrict) {
    console.error(skipMessage);
    process.exit(1);
  }

  console.info(skipMessage);
  process.exit(0);
}

process.exit(spawnSync(process.execPath, [CLI_PATH, 'setup-agents'], { stdio: 'inherit' }).status ?? 1);
