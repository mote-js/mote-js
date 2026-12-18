/**
 * База пилота: `node:sqlite` под `drizzle-orm` (9).
 *
 * У drizzle есть драйверы для `better-sqlite3`, `bun:sqlite`, libsql и прочих — и нет ни одного для
 * `DatabaseSync`, который Node отдаёт с 22-й версии. Разрывом правится один файл: drizzle ждёт от драйвера
 * `prepare(sql)` и statement с `all`/`get`/`run`, и `node:sqlite` даёт и то и другое. Чего он не даёт — это
 * `stmt.raw()`, способа better-sqlite3 вернуть строки массивами: каждый statement готовится дважды, второй раз
 * с `setReturnArrays(true)`, и по массивам drizzle раскладывает строку, когда поля выбраны позиционно.
 * Логические значения на входе становятся 0 и 1: SQLite их никогда не хранил, а `node:sqlite` в бинде
 * отказывает, а не угадывает.
 *
 * Таблицы описаны в `schema.ts`, а здесь та же форма записана как DDL: пилот сбрасывается удалением `data/`,
 * настоящему проекту вместо этого нужны миграции `drizzle-kit`.
 */

import { mkdirSync } from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { count } from 'drizzle-orm';
import { NoopLogger } from 'drizzle-orm/logger';
import { createTableRelationsHelpers, extractTablesRelationalConfig } from 'drizzle-orm/relations';
import { fillPlaceholders } from 'drizzle-orm/sql';
import {
  BaseSQLiteDatabase,
  type PreparedQueryConfig,
  SQLitePreparedQuery,
  SQLiteSession,
  SQLiteSyncDialect,
  SQLiteTransaction,
  type SQLiteTransactionConfig,
} from 'drizzle-orm/sqlite-core';
import * as drizzleUtils from 'drizzle-orm/utils';

import { siteRoot } from '../config.js';
import * as schema from './schema.js';

import type { StatementSync } from 'node:sqlite';

/** Форма `db` проекта: синхронная SQLite-база drizzle поверх `node:sqlite`. */
export type CookbookDb = BaseSQLiteDatabase<'sync', RunResult, typeof schema>;

/** Транзакция, какой её отдаёт `transaction` этого файла. */
type CookbookTransaction = SQLiteTransaction<'sync', RunResult, typeof schema, SchemaConfig['tables']>;

/** Схема в той форме, в которой drizzle передаёт её session-у и транзакции. */
type FullSchema = {
  fullSchema: typeof schema;
  schema: SchemaConfig['tables'];
  tableNamesMap: Record<string, string>;
};

/** То, чем statement наделяется изнутри session, но что не объявлено в типах drizzle. */
type JoinsCarrier = { joinsNotNullableMap?: Record<string, boolean> };

type Logger = { logQuery(query: string, params: unknown[]): void };

type Query = ReturnType<SQLiteSyncDialect['sqlToQuery']>;

/** Что drizzle прикладывает к запросу, кроме его текста: логгер сессии и способ разложить строки. */
type QueryExtras = {
  readonly fields: unknown;
  readonly logger: Logger;
  readonly mapper?: (rows: unknown[][]) => unknown;
};

/** Что сообщает запись — те два числа, которые даёт better-sqlite3 и которые даёт `node:sqlite`. */
type RunResult = {
  changes: number;
  lastInsertRowid: number;
};

type SchemaConfig = ReturnType<typeof extractTablesRelationalConfig>;

type SeedRecipe = {
  day: number;
  description: string;
  difficulty: 'easy' | 'hard' | 'normal';
  minutes: number;
  slug: string;
  steps: string[];
  tags: string[];
  title: string;
};

/** Конфигурация готового запроса: синхронный драйвер, результат `run` — числа changes/lastInsertRowid. */
type StatementConfig = PreparedQueryConfig & {
  all: unknown;
  execute: unknown;
  get: unknown;
  run: RunResult;
  type: 'sync';
  values: unknown;
};

/** Схема, названная один раз; те же колонки для query-билдера описаны в `schema.ts`. */
const DDL = `
create table if not exists recipes (
  id integer primary key autoincrement,
  slug text not null unique,
  title text not null,
  description text not null,
  minutes integer not null,
  difficulty text not null,
  steps text not null,
  tags text not null,
  created_at integer not null
);
create table if not exists users (
  id integer primary key autoincrement,
  login text not null unique,
  name text not null
);
create table if not exists sessions (
  token text primary key,
  user_id integer not null,
  created_at integer not null
);
`;

/** Рецептов хватает, чтобы список, поиск и prerender-страница были на что посмотреть. */
const SEED: SeedRecipe[] = [
  {
    day: 1,
    description: 'Свёкла, капуста и час терпения — суп, который на второй день вкуснее.',
    difficulty: 'normal',
    minutes: 90,
    slug: 'borsch',
    steps: [
      'Сварить бульон на говяжьих рёбрах, снимая пену.',
      'Свёклу потушить с уксусом и ложкой сахара — цвет останется красным.',
      'Обжарить лук с морковью, добавить томат и держать пять минут.',
      'В бульон положить капусту и картофель, через десять минут — зажарку и свёклу.',
      'Чеснок и зелень в конце, потом двадцать минут под крышкой.',
    ],
    tags: ['суп', 'овощи', 'праздник'],
    title: 'Борщ',
  },
  {
    day: 3,
    description: 'Рис, морковь, нут: один казан и никаких помешиваний.',
    difficulty: 'normal',
    minutes: 75,
    slug: 'plov',
    steps: [
      'Разогреть масло и обжарить мясо до корочки.',
      'Добавить морковь брусками и лук, жарить до золотого.',
      'Залить кипятком на два пальца, посолить, держать на сильном огне.',
      'Засыпать рис ровным слоем, убавить огонь и не мешать.',
      'Снять с огня, накрыть и дать постоять полчаса.',
    ],
    tags: ['казан', 'рис', 'мясо'],
    title: 'Плов',
  },
  {
    day: 5,
    description: 'Творог, одно яйцо, минимум муки — завтрак за пятнадцать минут.',
    difficulty: 'easy',
    minutes: 15,
    slug: 'syrniki',
    steps: [
      'Отжать творог и размять с яйцом и сахаром.',
      'Всыпать две ложки муки, дать массе постоять десять минут.',
      'Формировать шайбы мокрыми руками, обваливать в муке.',
      'Жарить на среднем огне по три минуты с каждой стороны.',
    ],
    tags: ['завтрак', 'творог', 'быстро'],
    title: 'Сырники',
  },
  {
    day: 7,
    description: 'Холодный суп, который собирается, пока варится яйцо.',
    difficulty: 'easy',
    minutes: 25,
    slug: 'okroshka',
    steps: [
      'Сварить яйца и охладить.',
      'Нарезать редис, огурцы и зелёный лук.',
      'Смешать с кефиром и холодной водой, посолить.',
      'Положить горчицу и уксус по ложке, подавать сразу.',
    ],
    tags: ['холодное', 'лето', 'быстро'],
    title: 'Окрошка на кефире',
  },
  {
    day: 9,
    description: 'Тонкое тесто, орехи и сироп, который впитывается за ночь.',
    difficulty: 'hard',
    minutes: 150,
    slug: 'pahlava',
    steps: [
      'Раскатать тесто в семь пластов, смазывать маслом.',
      'Между пластами — рубленые орехи с корицей.',
      'Резать ромбами до духовки и печь при 180 до хруста.',
      'Залить остывшим сиропом и накрыть на ночь.',
    ],
    tags: ['десерт', 'праздник', 'орехи'],
    title: 'Пахлава',
  },
];

/**
 * Раскладка строки по полям выбора.
 *
 * `mapResultRow` есть в сборке drizzle, но не в его публичных типах: её зовёт и штатный драйвер
 * `better-sqlite3`, и этот файл зовёт её так же. Имя берётся из namespace-импорта одним приведением, чтобы
 * весь остальной модуль `utils` оставался типизированным.
 */
const { mapResultRow } = drizzleUtils as unknown as {
  mapResultRow: (fields: unknown[], row: unknown[], joinsNotNullableMap?: Record<string, boolean>) => unknown;
};

let current: CookbookDb | null = null;

/** SQLite не хранит логические значения, и `node:sqlite` отказывается их bind-ить. */
function bind(params: unknown[]): never[] {
  return params.map((value) => (typeof value === 'boolean' ? Number(value) : value)) as never[];
}

/** Одно соединение на процесс: SQLite — файл, и два писателя дрались бы за него. */
export function db(): CookbookDb {
  current ??= open(dbFile());
  return current;
}

// --- файл и его первое содержимое ---------------------------------------------------------------

/**
 * Где лежит база.
 *
 * `data/cookbook.db` под папкой проекта, а не под `process.cwd()`: пилот запускается и `npm run dev -w
 * examples/cookbook`, и харнессом из корня репозитория, — база, переехавшая между этими двумя, есть загадка,
 * которую автор разгадывает сам. `COOKBOOK_DB` перекрывает путь, `:memory:` тоже.
 */
export function dbFile(): string {
  return process.env.COOKBOOK_DB ?? path.join(siteRoot(), 'data', 'cookbook.db');
}

function open(file: string): CookbookDb {
  // Папка своя, `data/` под проектом, и в git она не лежит: создать её здесь — значит запустить проект
  // из свежего checkout без ручного шага.
  if (file !== ':memory:') {
    mkdirSync(path.dirname(file), { recursive: true });
  }
  const client = new DatabaseSync(file);
  client.exec(DDL);
  const dialect = new SQLiteSyncDialect();
  const tables = extractTablesRelationalConfig(schema, createTableRelationsHelpers);
  const config = { fullSchema: schema, schema: tables.tables, tableNamesMap: tables.tableNamesMap };
  const session = new NodeSqliteSession(client, dialect, config);
  const db = new BaseSQLiteDatabase<'sync', RunResult, typeof schema>(
    'sync',
    dialect,
    session as never,
    config as never,
  );
  seed(db);
  return db;
}

/**
 * Statement в обеих формах: объектами — для строки, которую читает страница, массивами — для строки, которую
 * drizzle раскладывает по позициям.
 */
function pair(client: DatabaseSync, query: Query): { raw: StatementSync; stmt: StatementSync } {
  const stmt = client.prepare(query.sql);
  const raw = client.prepare(query.sql);
  raw.setReturnArrays(true);
  return { raw, stmt };
}

/**
 * Первый запуск набивает полки.
 *
 * Только пока таблица пуста: пилот правят через собственную админку, и сид, который при каждом старте затирает
 * эти правки, ничему автора не научит.
 */
function seed(database: CookbookDb): void {
  const { recipes, users } = schema;
  const countOf = database.select({ total: count() }).from(recipes).get() as { total: number };
  if (countOf.total === 0) {
    for (const item of SEED) {
      database
        .insert(recipes)
        .values({
          createdAt: new Date(Date.UTC(2026, 0, item.day, 8, 0, 0)),
          description: item.description,
          difficulty: item.difficulty,
          minutes: item.minutes,
          slug: item.slug,
          steps: item.steps,
          tags: item.tags,
          title: item.title,
        })
        .run();
    }
  }
  const people = database.select({ total: count() }).from(users).get() as { total: number };
  if (people.total === 0) {
    database.insert(users).values({ login: 'chef', name: 'Повар' }).run();
  }
}

/** Готовый запрос drizzle поверх `StatementSync`. */
class NodeSqlitePreparedQuery extends SQLitePreparedQuery<StatementConfig> {
  private readonly fields: unknown;
  private readonly logger: Logger;
  private readonly mapper: ((rows: unknown[][]) => unknown) | undefined;
  private readonly raw: StatementSync;
  private readonly stmt: StatementSync;

  /**
   * Признак «этот join не пустой» drizzle навешивает на statement прямо из session; поля нет в публичных
   * типах, поэтому читается приведением.
   */
  private get joins(): Record<string, boolean> | undefined {
    return (this as unknown as JoinsCarrier).joinsNotNullableMap;
  }

  constructor(client: DatabaseSync, query: Query, executeMethod: 'all' | 'get' | 'run', extras: QueryExtras) {
    super('sync', executeMethod, query);
    const statements = pair(client, query);
    this.stmt = statements.stmt;
    this.raw = statements.raw;
    this.logger = extras.logger;
    this.fields = extras.fields;
    this.mapper = extras.mapper;
  }

  all(placeholderValues?: Record<string, unknown>): unknown[] {
    const params = bind(fillPlaceholders(this.query.params, placeholderValues ?? {}));
    this.logger.logQuery(this.query.sql, params);
    if (!this.fields && !this.mapper) {
      return this.stmt.all(...params);
    }
    const rows = this.raw.all(...params) as unknown as unknown[][];
    if (this.mapper) {
      return this.mapper(rows) as unknown[];
    }
    return rows.map((row) => mapResultRow(this.fields as never, row, this.joins));
  }

  get(placeholderValues?: Record<string, unknown>): unknown {
    const params = bind(fillPlaceholders(this.query.params, placeholderValues ?? {}));
    this.logger.logQuery(this.query.sql, params);
    if (!this.fields && !this.mapper) {
      return this.stmt.get(...params);
    }
    const row = this.raw.get(...params) as undefined | unknown[];
    if (!row) {
      return undefined;
    }
    return this.mapper ? this.mapper([row]) : mapResultRow(this.fields as never, row, this.joins);
  }

  run(placeholderValues?: Record<string, unknown>): RunResult {
    const params = bind(fillPlaceholders(this.query.params, placeholderValues ?? {}));
    this.logger.logQuery(this.query.sql, params);
    return this.stmt.run(...params) as RunResult;
  }

  values(placeholderValues?: Record<string, unknown>): unknown[][] {
    const params = bind(fillPlaceholders(this.query.params, placeholderValues ?? {}));
    this.logger.logQuery(this.query.sql, params);
    return this.raw.all(...params) as unknown as unknown[][];
  }
}

class NodeSqliteSession extends SQLiteSession<'sync', RunResult, typeof schema, SchemaConfig['tables']> {
  private readonly client: DatabaseSync;
  private readonly logger: Logger;
  /** Диалект лежит в приватном поле базового класса и оттуда не виден; транзакции он нужен здесь. */
  private readonly ownDialect: SQLiteSyncDialect;
  private readonly ownSchema: FullSchema | undefined;

  constructor(
    client: DatabaseSync,
    dialect: SQLiteSyncDialect,
    schemaConfig: FullSchema | undefined,
    options: { logger?: Logger } = {},
  ) {
    super(dialect);
    this.client = client;
    this.logger = options.logger ?? new NoopLogger();
    this.ownDialect = dialect;
    this.ownSchema = schemaConfig;
    // Базовый класс читает схему с экземпляра — она нужна транзакции, которую он возвращает.
    (this as unknown as { schema: unknown }).schema = schemaConfig;
  }

  prepareQuery(
    query: Query,
    fields: unknown,
    executeMethod: 'all' | 'get' | 'run',
    _isResponseInArrayMode: boolean,
    mapper?: (rows: unknown[][]) => unknown,
  ): NodeSqlitePreparedQuery {
    return new NodeSqlitePreparedQuery(this.client, query, executeMethod, {
      fields,
      logger: this.logger,
      mapper,
    });
  }

  /**
   * Одна транзакция, без savepoint-ов.
   *
   * У `node:sqlite` нет помощника `db.transaction()`, и пилот вложенных транзакций не делает — проекту, которому
   * нужно, подойдёт `drizzle-orm/better-sqlite3` с его savepoint-ами, а не эти шесть строк.
   */
  transaction<T>(run: (tx: CookbookTransaction) => T, _config?: SQLiteTransactionConfig): T {
    this.client.exec('begin');
    try {
      // Абстрактен класс только в типах: штатный драйвер `better-sqlite3` вызывает тот же конструктор.
      const Transaction = SQLiteTransaction as unknown as new (
        kind: 'sync',
        dialect: SQLiteSyncDialect,
        session: NodeSqliteSession,
        schema: FullSchema | undefined,
      ) => CookbookTransaction;
      const tx = new Transaction('sync', this.ownDialect, this, this.ownSchema);
      const result = run(tx);
      this.client.exec('commit');
      return result;
    } catch (error) {
      this.client.exec('rollback');
      throw error;
    }
  }
}
