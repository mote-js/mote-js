/**
 * Таблицы пилота (9).
 *
 * Здесь их описывает `drizzle-orm`, а `client.ts` пишет ту же форму как DDL: настоящий проект генерирует
 * миграции через `drizzle-kit`, пилоту достаточно одного описания — удаление папки `data/` и есть весь сброс.
 *
 * Две колонки держат JSON (`steps`, `tags`): `mode: 'json'` — то, что даёт loader'у массив вместо строки,
 * которую странице пришлось бы делить вручную (6).
 */

import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';

/** Три градуса сложности — те слова, которые печатает карточка. */
export type Difficulty = 'easy' | 'hard' | 'normal';

/** Рецепт: то, что показывает страница, и то, что пишет форма админки. */
const recipes = sqliteTable('recipes', {
  /** Секунды от эпохи: `mode: 'timestamp'` даёт `Date`, а `Date` переживает `#__data__` (6). */
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  /** Одно предложение — его читают карточка списка, `meta description` и `og:description`. */
  description: text('description').notNull(),
  /** `easy` | `normal` | `hard`; текст, а не число, потому что страница его печатает. */
  difficulty: text('difficulty').notNull().$type<Difficulty>(),
  id: integer('id').primaryKey({ autoIncrement: true }),
  minutes: integer('minutes').notNull(),
  /** Часть адреса: `/recipes/borsch`. Уникальна, поэтому правка slug-а меняет и страницу. */
  slug: text('slug').notNull().unique(),
  /** Порядок действий, `string[]`; `$type` нужна, чтобы об этом знал query-билдер, а не один комментарий. */
  steps: text('steps', { mode: 'json' }).notNull().$type<string[]>(),
  /** `string[]` — по ним ищет страница списка и печатает их ссылками. */
  tags: text('tags', { mode: 'json' }).notNull().$type<string[]>(),
  title: text('title').notNull(),
});

/** Открытые сессии: кука держит токен, эта таблица говорит, чей он. */
const sessions = sqliteTable('sessions', {
  createdAt: integer('created_at', { mode: 'timestamp' }).notNull(),
  token: text('token').primaryKey(),
  userId: integer('user_id').notNull(),
});

/** Единственная учётная запись, которая нужна пилоту; настоящий сайт знает про хеш пароля. */
const users = sqliteTable('users', {
  id: integer('id').primaryKey({ autoIncrement: true }),
  login: text('login').notNull().unique(),
  name: text('name').notNull(),
});

export type RecipeRow = typeof recipes.$inferSelect;
export type UserRow = typeof users.$inferSelect;

export { recipes, sessions, users };
