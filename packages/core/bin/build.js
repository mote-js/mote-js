#!/usr/bin/env node

import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPackage } from '@mote-js/tooling/bin/rolldown/build-package.mjs';

// Три входа — публичный API, сервер и Vite-плагин — делят `err-code`, `renderer`, `router`, `signals`
// и `template`: code splitting держит каждый общий модуль в одном чанке, чтобы хост, импортирующий
// два входа, встретил один граф сигналов, а не копию на каждый вход.
// Рантайм-зависимости остаются вне бандла: `htmlparser2` кормит парсер шаблонов, `postcss` и
// `postcss-selector-parser` — скоупинг стилей, `typescript` — тайпчек выражений, `vite` — хост
// плагина; инлайн любого из них вложил бы сотни тысяч строк, которые у хоста уже есть.
const EXTERNAL = ['htmlparser2', 'postcss', 'postcss-selector-parser', 'typescript', 'vite'];

const packageRoot = path.dirname(path.dirname(fileURLToPath(import.meta.url)));

try {
  await buildPackage({
    codeSplitting: true,
    // Ключи — имена выходных файлов: rolldown не выводит подкаталоги из имён входов сам,
    // а без явных имён три `index.ts` схлопнулись бы в index.js / index2.js / index3.js.
    entry: {
      index: path.join(packageRoot, 'src', 'index.ts'),
      'server/index': path.join(packageRoot, 'src', 'server', 'index.ts'),
      'vite/index': path.join(packageRoot, 'src', 'vite', 'index.ts'),
    },
    external: EXTERNAL,
    outFile: path.join(packageRoot, 'dist', 'index.js'),
    packageRoot,
    tscProject: 'tsconfig.build.json',
  });
} catch (cause) {
  console.error(cause instanceof Error ? cause.message : String(cause));
  process.exit(1);
}
