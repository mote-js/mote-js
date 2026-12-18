/**
 * То, что пилот знает о машине, на которой запущен (9).
 *
 * Четыре значения, и ни одно из них не секрет репозитория: папка проекта, адрес, относительно которого
 * пишутся ссылки, пароль, который принимает форма входа, и имя куки с сессией. Настоящий проект читает
 * боевую конфигурацию, пилот — окружение; `.env` рядом с проектом подключается, если он есть, поэтому
 * сам `.env` в git не идёт, а `.env.example` идёт.
 */

import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

/** Кука, в которой ездит токен сессии; `HttpOnly` — потому что прочитать её странице не нужно. */
const SESSION_COOKIE = 'cookbook-session';

/**
 * Папка проекта.
 *
 * `data/` и `.env` ищутся под ней, а не под `process.cwd()`: пилот запускается и `npm run dev -w
 * examples/cookbook`, и харнессом из корня репозитория, — база, которая переехала между этими двумя, есть
 * загадка, которую автор разгадывает сам.
 */
export function siteRoot(): string {
  return path.resolve(process.env.COOKBOOK_ROOT ?? process.cwd());
}

/** Читает `.env` в корне проекта, если он на этой машине есть. Когда читать нечего — молчит. */
export function loadEnv(): void {
  const file = path.join(siteRoot(), '.env');
  if (!existsSync(file)) {
    return;
  }
  for (const line of readFileSync(file, 'utf8').split('\n')) {
    const [name, ...rest] = line.trim().split('=');
    if (rest.length === 0 || !name || name.startsWith('#') || process.env[name]) {
      continue;
    }
    process.env[name] = rest
      .join('=')
      .trim()
      .replaceAll(/^["']|["']$/g, '');
  }
}

/** Начало адресов для `canonical`, `og:url` и JSON-LD; боевой сайт называет своё. */
export function siteOrigin(): string {
  return (process.env.COOKBOOK_ORIGIN ?? 'http://localhost:5173').replace(/\/+$/, '');
}

/** Абсолютный адрес страницы — такой, каким его видно из документа. */
export function absoluteUrl(pathname: string): string {
  return `${siteOrigin()}${pathname.startsWith('/') ? pathname : `/${pathname}`}`;
}

/**
 * Пароль, который принимает форма входа.
 *
 * Постоянное значение здесь сознательное: шаг 9 проверяет, что middleware держит папку, а форма входа её
 * открывает, — а не что секрет стоек. Боевой сайт задаёт `COOKBOOK_ADMIN_PASSWORD`.
 */
export function adminPassword(): string {
  return process.env.COOKBOOK_ADMIN_PASSWORD ?? 'borsch';
}

export { SESSION_COOKIE };
