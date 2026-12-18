/**
 * То, что знают оба берега (9).
 *
 * Здесь нет ни базы, ни node: этот файл читают и `index.server.ts`, и `index.client.ts`, а второй не должен
 * тянуть за собой `node:sqlite` (5, 6). Поэтому типы страницы — те же для сервера и для шаблона, числа
 * превращаются в текст одним способом, и разметка `<head>` собирается здесь же.
 *
 * `esc` нужен потому, что данные пишет человек через форму: заголовок со скобкой не должен открыть новый
 * атрибут в разметке, которую мы же и вставляем в `meta`.
 *
 * Типы страниц — `type`, а не `interface`: `defineLoader` ждёт `Record<string, unknown>`, и неявный индексный
 * член TS даёт только алиасу объекта — интерфейс под тот же знак не подходит, и страница спотыкается о
 * собственную подсказку типа.
 */

import type { Difficulty, RecipeRow } from './db/schema.ts';

/** Список рецептов в админке; `note` — то, что случилось с прошлой формой. */
export type AdminData = { absolute: string; note: string; rows: RecipeItem[] };

/** Форма правки и форма нового рецепта — один набор полей на обеих. */
export type EditorData = {
  absolute: string;
  draft: RecipeForm;
  mode: 'edit' | 'new';
  /** Что случилось после записи: страница остаётся на месте, а слово «Сохранено» показывает. */
  note: string;
  /** Что не принято формой; пустая строка — подсказки нет. */
  problem: string;
};

/** Главная: последние, облако тегов и цифра для шапки. */
export type HomeData = {
  absolute: string;
  heading: string;
  latest: RecipeItem[];
  lead: string;
  tags: TagCount[];
  total: number;
};

/** Обёртка админки: кто сидит в кресле. */
export type LayoutData = { cook: string };

/** Список с поиском: `q` и `tag` приходят из строки запроса, loader отдаёт их как `term` и `tag` (9). */
export type ListData = {
  absolute: string;
  found: number;
  rows: RecipeItem[];
  tag: string;
  tags: TagCount[];
  term: string;
};

/** Вход: подсказка про пароль и адрес для `canonical`. */
export type LoginData = { absolute: string; problem: string };

/** Статическая страница: из loader'а ей нужен только собственный адрес. */
export type PageData = { absolute: string; heading: string };

/** Один рецепт и соседи по времени — те самые `m-link`, которые проверяют 8.5. */
export type RecipeData = {
  absolute: string;
  next: null | RecipeItem;
  prev: null | RecipeItem;
  recipe: RecipeItem;
};

/** Что прислала форма рецепта, до похода в базу. */
export type RecipeDraft = {
  description: string;
  difficulty: Difficulty;
  minutes: number;
  slug: string;
  steps: string[];
  tags: string[];
  title: string;
};

/** Что лежит в форме рецепта: те же поля, но текстом, каким их отдаёт `input`. */
export type RecipeForm = {
  description: string;
  difficulty: Difficulty;
  minutes: string;
  slug: string;
  /** Шаги — одна строка на шаг: так их печатает `textarea`. */
  stepsText: string;
  tagsText: string;
  title: string;
};

/** Рецепт в том виде, в каком его видит страница: массивы вместо колонок json. */
export type RecipeItem = {
  createdAt: Date;
  description: string;
  difficulty: Difficulty;
  minutes: number;
  slug: string;
  steps: string[];
  tags: string[];
  title: string;
};

/** Тег со счётчиком — их печатает облако на главной и фильтр на списке. */
export type TagCount = {
  name: string;
  total: number;
};

/** Порядок: значения `select` в форме и ключи `DIFFICULTY` — один список, а не два. */
const DIFFICULTIES: readonly Difficulty[] = ['easy', 'normal', 'hard'];

/** Те же три слова, что печатает карточка; форма админки предлагает их же. */
const DIFFICULTY: Record<Difficulty, string> = {
  easy: 'просто',
  hard: 'сложно',
  normal: 'средне',
};

const ENTITIES = new Map([
  ["'", '&#39;'],
  ['"', '&quot;'],
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
]);

/**
 * То, что попадает в `<head>` каждого документа: вьюпорт без него не проходит ни одна проверка мобильных
 * страниц, иконка одним `data:`-ом, чтобы пилот не плодил запросов, которых у него нет.
 */
const FAVICON =
  "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 16 16'>" +
  "<text y='13' font-size='13'>\u{1F372}</text></svg>";

/** Как сайт называет себя — в шапке, в `og:site_name` и в `<title>`. */
const SITE = {
  description: 'Пилот Mote JS: рецепты приходят из базы, форма пишет обратно тем же адресом.',
  name: 'Моте кулинарный',
} as const;

const SITE_HEAD = [
  '<meta name="viewport" content="width=device-width, initial-scale=1">',
  '<meta name="theme-color" content="#b4552b">',
  `<link rel="icon" href="${FAVICON}">`,
].join('\n');

/**
 * Колонки json честны только с тем, кто их кладёт.
 *
 * Форма пишет строками, `mode: 'json'` их так и хранит, и один раз попавший в базу текст вместо массива не
 * должен уронить страницу: список возвращается пустым, а страница его переживёт.
 */
function asText(value: unknown): string[] {
  if (Array.isArray(value)) {
    return value.filter((one): one is string => typeof one === 'string');
  }
  if (typeof value === 'string') {
    try {
      return asText(JSON.parse(value));
    } catch {
      return [];
    }
  }
  return [];
}

/** Дата в метаданных и в JSON-LD: `YYYY-MM-DD`, без времени и без часового пояса. */
export function dateText(at: Date): string {
  return at.toISOString().slice(0, 10);
}

/** Разбор и проверка: подсказка остаётся, а набранное возвращается в форму — неудачная запись не должна стирать ввод. */
export function draftOf(fields: FormData, slug = ''): { draft?: RecipeDraft; form: RecipeForm; problem: string } {
  const form = formFrom(fields);
  const at = (slug || form.slug || slugOf(form.title)).toLowerCase();
  if (form.title === '') {
    return { form, problem: 'Нужно название рецепта.' };
  }
  if (!/^[a-z0-9-]+$/.test(at)) {
    return { form: { ...form, slug: at }, problem: 'В адресе только строчные латинские буквы, цифры и дефис.' };
  }
  const steps = form.stepsText
    .split('\n')
    .map((line) => line.trim())
    .filter((line) => line !== '');
  if (steps.length === 0) {
    return { form, problem: 'Нужен хотя бы один шаг.' };
  }
  const raw = Number.parseInt(form.minutes, 10);
  const minutes = Number.isFinite(raw) && raw > 0 ? raw : 30;
  return {
    draft: {
      description: form.description || `${form.title} — ${minutesText(minutes)}.`,
      difficulty: form.difficulty,
      minutes,
      slug: at,
      steps,
      tags: form.tagsText
        .split(',')
        .map((tag) => tag.trim().toLowerCase())
        .filter((tag) => tag !== ''),
      title: form.title,
    },
    form: { ...form, minutes: String(minutes), slug: at },
    problem: '',
  };
}

/** Текст в разметке и в значении атрибута. */
export function esc(value: string): string {
  return value.replaceAll(/[&<>"']/g, (ch) => ENTITIES.get(ch) ?? ch);
}

/**
 * Поле формы текстом.
 *
 * `FormData.get` отдаёт и `File`, а строкой считается только строка: значение, пришедшее файлом, читается как
 * пустое, а не как `[object File]` в базе.
 */
export function fieldText(fields: FormData, name: string): string {
  const value = fields.get(name);
  return typeof value === 'string' ? value : '';
}

/** То, что прислала форма, в полях формы: поля `input` живут строками. */
export function formFrom(fields: FormData): RecipeForm {
  const difficulty = fieldText(fields, 'difficulty') as Difficulty;
  return {
    description: fieldText(fields, 'description').trim(),
    difficulty: DIFFICULTIES.includes(difficulty) ? difficulty : 'normal',
    minutes: fieldText(fields, 'minutes').trim() || '30',
    slug: fieldText(fields, 'slug').trim(),
    stepsText: fieldText(fields, 'steps'),
    tagsText: fieldText(fields, 'tags'),
    title: fieldText(fields, 'title').trim(),
  };
}

/** Запись или черновик → поля формы; `null` даёт пустую форму для нового рецепта. */
export function formOf(item: null | RecipeDraft | RecipeItem): RecipeForm {
  if (!item) {
    return { description: '', difficulty: 'normal', minutes: '30', slug: '', stepsText: '', tagsText: '', title: '' };
  }
  return {
    description: item.description,
    difficulty: item.difficulty,
    minutes: String(item.minutes),
    slug: item.slug,
    stepsText: item.steps.join('\n'),
    tagsText: item.tags.join(', '),
    title: item.title,
  };
}

/**
 * Структурированные данные одной строкой.
 *
 * Их читает поисковик, а не браузер, поэтому здесь важнее две мелочи: значение обязано быть валидным json, и
 * угловые скобки внутри текста уходят как `\u003c` — скрипт заканчивается первым `</script>` подряд, и цитата
 * из кулинарной книги с такой скобкой иначе закрыла бы тег раньше времени.
 */
export function jsonLd(value: unknown): string {
  const text = JSON.stringify(value).replaceAll('<', '\\u003c').replaceAll('>', '\\u003e');
  return `<script type="application/ld+json">${text}</script>`;
}

/** `<meta>` одной строкой: `og:*`, `twitter:*` и всё остальное, что не влезло в поля `head`. */
export function meta(name: string, content: string): string {
  // `og:*` по своей спецификации живёт на `property`, остальное — на `name`; имена здесь наши, их нечего проверять.
  const key = name.startsWith('og:') ? 'property' : 'name';
  return `<meta ${key}="${name}" content="${esc(content)}">`;
}

/** Минуты по-человечески: `90` становится `1 ч 30 мин`, а `15` остаётся `15 мин`. */
export function minutesText(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  if (hours === 0) {
    return `${rest} мин`;
  }
  return rest === 0 ? `${hours} ч` : `${hours} ч ${rest} мин`;
}

/**
 * `Recipe` — то, за что поисковик показывает карточку рецепта в выдаче (9).
 *
 * Полноценной карточке нужны `recipeIngredient`, а колонки под ингредиенты в схеме шага 9 нет: теги уходят в
 * `keywords`, шаги — в инструкции. Проекту, который хочет карточку целиком, добавить `ingredients` в таблицу.
 */
export function recipeLd(recipe: RecipeItem, url: string): string {
  return jsonLd({
    '@context': 'https://schema.org',
    '@type': 'Recipe',
    datePublished: dateText(recipe.createdAt),
    description: recipe.description,
    keywords: recipe.tags.join(', '),
    name: recipe.title,
    recipeCategory: DIFFICULTY[recipe.difficulty],
    recipeInstructions: recipe.steps.map((text) => ({ '@type': 'HowToStep', text })),
    totalTime: `PT${Math.max(1, Math.round(recipe.minutes))}M`,
    url,
  });
}

/** Кусок `<head>` для соцсетей: `og:` плюс `canonical`, который ищет поисковик. */
export function share(url: string, title: string, description: string, type = 'article'): string {
  return [
    `<link rel="canonical" href="${esc(url)}">`,
    meta('og:site_name', SITE.name),
    meta('og:type', type),
    meta('og:title', title),
    meta('og:description', description),
    meta('og:url', url),
    meta('twitter:card', 'summary'),
  ].join('');
}

/**
 * Адрес из названия.
 *
 * Транслитерации здесь сознательно нет: русское слово дало бы пустой slug, и форма попросила бы адрес у автора
 * вместо того, чтобы придумать его сама.
 */
function slugOf(title: string): string {
  return title
    .toLowerCase()
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-+|-+$/g, '');
}

/** Та же запись, что лежит в базе, в форме, которую читает шаблон. */
export function toItem(row: RecipeRow): RecipeItem {
  return {
    createdAt: row.createdAt,
    description: row.description,
    difficulty: row.difficulty,
    minutes: row.minutes,
    slug: row.slug,
    steps: asText(row.steps),
    tags: asText(row.tags),
    title: row.title,
  };
}

export { DIFFICULTIES, DIFFICULTY, SITE, SITE_HEAD };
