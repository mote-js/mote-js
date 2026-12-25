/**
 * Запросы пилота (9).
 *
 * Страницы не знают drizzle: каждая читает свой список через эту функцию, а как он построен — вопрос одного
 * файла. Так `index.server.ts` остаётся тем, чем он и должен быть, — пятью строками про данные страницы (6).
 *
 * Поиск идёт по `lower()`: `LIKE` в SQLite различает регистр для кириллицы, и «БОРЩ» не нашёл бы «борщ», что
 * на кулинарном сайте заметно сразу. `%` и `_` из вопроса убираются — `LIKE` читает их как маски, а посетитель
 * набирает названия.
 */

import { and, asc, count, desc, eq, or, sql } from 'drizzle-orm';

import { db } from './db/client.js';
import { recipes } from './db/schema.js';
import { type RecipeItem, type TagCount, toItem } from './site.js';

/** Сколько рецептов показывает главная и список без запроса. */
const PAGE_SIZE = 8;

/** Один рецепт по адресу; `null` — страница отвечает 404. */
export function bySlug(slug: string): null | RecipeItem {
  const row = db().select().from(recipes).where(eq(recipes.slug, slug)).get();
  return row ? toItem(row) : null;
}

/** Все рецепты, новые сверху: их печатает таблица админки. */
export function every(): RecipeItem[] {
  return db().select().from(recipes).orderBy(desc(recipes.createdAt), desc(recipes.id)).all().map(toItem);
}

/** Список и его условие: `term` ищется по названию, описанию и тегам, `tag` берёт колонку тегов целиком. */
export function find(options: { limit?: number; tag?: string; term?: string }): {
  found: number;
  rows: RecipeItem[];
  tag: string;
  term: string;
} {
  const term = (options.term ?? '').trim();
  const tag = (options.tag ?? '').trim().toLowerCase();
  const conditions = [];
  if (term !== '') {
    const pattern = `%${like(term)}%`;
    conditions.push(
      or(
        sql`lower(${recipes.title}) like ${pattern}`,
        sql`lower(${recipes.description}) like ${pattern}`,
        // Теги лежат в колонке как json-массив, поэтому ищется `"тег"` прямо в тексте: SQLite не знает про json-поля.
        sql`lower(${recipes.tags}) like ${`%"${like(tag || term)}"%`}`,
      ),
    );
  }
  if (tag !== '') {
    conditions.push(sql`lower(${recipes.tags}) like ${`%"${like(tag)}"%`}`);
  }
  const where = conditions.length > 0 ? and(...conditions) : undefined;
  // `found` считается отдельно от списка: страница показывает, сколько подошло, а не сколько влезло в выдачу.
  const counted = db().select({ total: count() }).from(recipes).where(where).get() as { total: number };
  const rows = db()
    .select()
    .from(recipes)
    .where(where)
    .orderBy(desc(recipes.createdAt), desc(recipes.id))
    .limit(options.limit ?? PAGE_SIZE)
    .all();
  return { found: counted.total, rows: rows.map(toItem), tag, term };
}

/** Текст для `LIKE` без его масок. */
function like(value: string): string {
  return value.toLowerCase().replaceAll(/[%_]/g, '');
}

/**
 * Соседи по времени: `m-link` между рецептами.
 *
 * Одна навигация от страницы к странице и есть тот путь, который проверяет шаг 8.5: у целевого адреса свои
 * данные, и клиент идёт за ними на сервер, не пересобирая шапку сайта.
 */
export function neighbours(slug: string): { next: null | RecipeItem; prev: null | RecipeItem } {
  const rows = db().select().from(recipes).orderBy(asc(recipes.createdAt), asc(recipes.id)).all();
  const at = rows.findIndex((row) => row.slug === slug);
  if (at < 0) {
    return { next: null, prev: null };
  }
  const prev = rows[at - 1];
  const next = rows[at + 1];
  return { next: next ? toItem(next) : null, prev: prev ? toItem(prev) : null };
}

/**
 * Запись рецепта: новый или правка — одна функция.
 *
 * Форма отдаёт `slug`, и по нему решается, обновлять строку или вставлять: страница правки и страница нового
 * рецепта пишутся одинаково, а loader читает метод запроса (8.5).
 */
export function put(draft: {
  description: string;
  difficulty: RecipeItem['difficulty'];
  minutes: number;
  slug: string;
  steps: string[];
  tags: string[];
  title: string;
}): void {
  const isKnown = bySlug(draft.slug) !== null;
  if (isKnown) {
    db()
      .update(recipes)
      .set({
        description: draft.description,
        difficulty: draft.difficulty,
        minutes: draft.minutes,
        steps: draft.steps,
        tags: draft.tags,
        title: draft.title,
      })
      .where(eq(recipes.slug, draft.slug))
      .run();
    return;
  }
  db()
    .insert(recipes)
    .values({ ...draft, createdAt: new Date() })
    .run();
}

/** Последние записанные — те, что идут на главной. */
export function recent(limit = PAGE_SIZE): RecipeItem[] {
  return db().select().from(recipes).orderBy(desc(recipes.createdAt), desc(recipes.id)).limit(limit).all().map(toItem);
}

/** Удаление по адресу; чужой slug не мешает: `changes` просто останется нулевым. */
export function remove(slug: string): void {
  db().delete(recipes).where(eq(recipes.slug, slug)).run();
}

/** slug-ы для статического экспорта: этот список отдаёт `prerender` (8). */
export function slugs(): string[] {
  return db()
    .select({ slug: recipes.slug })
    .from(recipes)
    .orderBy(asc(recipes.slug))
    .all()
    .map((row) => row.slug);
}

/** Теги со счётчиком — облако на главной и кнопки фильтра на списке. */
export function tags(): TagCount[] {
  const counts = new Map<string, number>();
  for (const row of db().select({ tags: recipes.tags }).from(recipes).all()) {
    const list = Array.isArray(row.tags) ? row.tags : [];
    for (const one of list) {
      if (typeof one !== 'string') {
        continue;
      }
      const name = one.toLowerCase();
      counts.set(name, (counts.get(name) ?? 0) + 1);
    }
  }
  return [...counts.entries()]
    .map(([name, total]) => ({ name, total }))
    .sort((a, b) => b.total - a.total || (a.name < b.name ? -1 : 1));
}

/** Сколько рецептов всего — цифра рядом со ссылкой на список. */
export function total(): number {
  const row = db().select({ total: count() }).from(recipes).get() as { total: number };
  return row.total;
}

export { PAGE_SIZE };
