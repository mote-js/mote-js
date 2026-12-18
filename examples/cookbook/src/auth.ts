/**
 * Сессия админки (9).
 *
 * Три функции и одна таблица: вход заводит запись в `sessions` и пишет её токен в куку, страница читает куку и
 * находит повара, выход убирает и то, и другое. Кука `HttpOnly`, потому что прочитать её нужно серверу, а не
 * странице, и `SameSite=Lax`, потому что форма идёт с этого же сайта.
 *
 * Всё это — серверный код: он импортирует базу, и поэтому живёт вне `index.client.ts` (5, 6).
 */

import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';

import { adminPassword, SESSION_COOKIE } from './config.js';
import { db } from './db/client.js';
import { sessions, type UserRow, users } from './db/schema.js';

import type { CookieStore } from '@mote-js/core/server';

/** Неделя — столько, сколько пилот держит вход без напоминания. */
const WEEK_SECONDS = 7 * 24 * 60 * 60;

/** Кто стоит за запросом, если кука жива и запись в таблице не удалена. */
export function currentCook(cookies: CookieStore): null | UserRow {
  const token = cookies.get(SESSION_COOKIE);
  if (!token) {
    return null;
  }
  const found = db()
    .select({ user: users })
    .from(sessions)
    .innerJoin(users, eq(users.id, sessions.userId))
    .where(eq(sessions.token, token))
    .get();
  return found?.user ?? null;
}

/**
 * Вход по паролю.
 *
 * Отвечает повара, если пароль тот, и ничего — если нет: страница решает по ответу, редиректить или нарисовать
 * подсказку. Средство от перебора здесь не ставится сознательно — у шага 9 другая проверка.
 */
export function signIn(cookies: CookieStore, password: string): null | UserRow {
  if (password !== adminPassword()) {
    return null;
  }
  const chef = db().select().from(users).where(eq(users.login, 'chef')).get();
  if (!chef) {
    return null;
  }
  const token = randomUUID();
  db().insert(sessions).values({ createdAt: new Date(), token, userId: chef.id }).run();
  cookies.set(SESSION_COOKIE, token, { httpOnly: true, maxAge: WEEK_SECONDS, path: '/', sameSite: 'lax' });
  return chef;
}

/** Выход: запись уходит из таблицы, кука — из браузера. */
export function signOut(cookies: CookieStore): void {
  const token = cookies.get(SESSION_COOKIE);
  if (token) {
    db().delete(sessions).where(eq(sessions.token, token)).run();
  }
  cookies.delete(SESSION_COOKIE, { path: '/' });
}
