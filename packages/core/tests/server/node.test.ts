// Адаптер node:http (8): сокет становится `Request`, ответ — строкой статуса, заголовками и телом.
// Сервер настоящий, на порту 0: проверка живёт ровно столько, сколько держит сокет.
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { Readable, Writable } from 'node:stream';
import { fileURLToPath } from 'node:url';
import { afterAll, describe, expect, it } from 'vitest';

import {
  createAssetReader,
  createHandler,
  createNodeHandler,
  defineLoader,
  sendNodeResponse,
  serve,
  toRequest,
} from '../../src/server/index.js';

import type { IncomingMessage, ServerResponse } from 'node:http';
import type { RouteRecord } from '../../src/router/matcher.js';

const ROUTES: RouteRecord[] = [
  {
    component: { template: '<h1>{data?.name ?? "дом"}</h1>' },
    loader: {
      load: defineLoader(async ({ cookies, request }) => {
        if (request.method !== 'POST') {
          return {};
        }
        const body = (await request.json()) as { name?: string };
        cookies.set('seen', seen(body.name ?? 'empty'));
        return { name: body.name ?? null };
      }),
    },
    path: '/',
  },
  {
    component: { template: '<p>потерялся</p>' },
    loader: {
      load: defineLoader(async ({ cookies }) => {
        cookies.set('a', '1');
        cookies.set('b', '2', { path: '/lost' });
        return {};
      }),
    },
    path: '/lost',
  },
];

// `assets` (8): собранный сервер читает папку сборки с диска — чанки, листы, то, что туда положил `public/`.
// Документы остаются делом обработчика: `.html` с диска не отдаётся ни при каком `assets`.
const TMP = fileURLToPath(new URL('./tmp/node', import.meta.url));

/** Минимум, который `toRequest` читает из `IncomingMessage`: метод, url и банка заголовков. */
const fake = (raw: Record<string, unknown>): IncomingMessage => raw as unknown as IncomingMessage;

/** Значение куки — ascii: заголовок не выносит кириллицу, и проект кодирует сам (6). */
const seen = (name: string): string => encodeURIComponent(name);

/** Тот же минимум, но с телом: `Readable.toWeb` требует настоящего потока, а `fetch` — байтов, не строк. */
const withBody = (chunks: string[], raw: Record<string, unknown>): IncomingMessage => {
  const stream = Readable.from(chunks.map((chunk) => Buffer.from(chunk, 'utf8')));
  return Object.assign(stream, raw) as unknown as IncomingMessage;
};

/** Папка `dist/client`, записанная руками: имя с хэшем, имя без него и то, что лежит выше. */
function bundle(): string {
  rmSync(TMP, { force: true, recursive: true });
  const files: Record<string, string> = {
    '.vite/manifest.json': '{"src/index.ts":{"file":"assets/index-KrnxlJLW.js"}}',
    'assets/index-fTnR5-cQ.css': 'body{margin:0}',
    'assets/index-KrnxlJLW.js': 'console.log("гидратация");',
    'index.html': '<!doctype html><html><body>файл из public/</body></html>',
    'robots.txt': 'User-agent: *',
  };
  for (const [file, text] of Object.entries(files)) {
    const at = path.join(TMP, file);
    mkdirSync(path.dirname(at), { recursive: true });
    writeFileSync(at, text, 'utf8');
  }
  writeFileSync(path.join(TMP, '..', 'secret.txt'), 'не для отдачи', 'utf8');
  return TMP;
}

describe('toRequest', () => {
  it('url собирается из forwarded-протокола и хоста', () => {
    const request = toRequest(
      fake({
        headers: { host: 'socket.local', 'x-forwarded-host': 'example.com', 'x-forwarded-proto': 'https' },
        method: 'GET',
        url: '/blog?page=2',
      }),
    );
    expect(request.url).toBe('https://example.com/blog?page=2');
    expect(request.method).toBe('GET');
    expect(request.headers.get('host')).toBe('socket.local');
  });

  it('без forwarded остаются хост и схема сокета', () => {
    const request = toRequest(fake({ headers: { host: 'localhost:3000' }, method: 'GET', url: '/' }));
    expect(request.url).toBe('http://localhost:3000/');
  });

  it('GET приходит без тела, POST — со стримом, который читается', async () => {
    expect(toRequest(fake({ headers: {}, method: 'GET', url: '/' })).body).toBeNull();

    const post = toRequest(
      withBody(['{"name":"щ"}'], { headers: { 'content-type': 'application/json' }, method: 'POST', url: '/' }),
    );
    expect(post.body).not.toBeNull();
    await expect(post.json()).resolves.toEqual({ name: 'щ' });
  });

  it('повторённый заголовок доезжает объединённой строкой', () => {
    const request = toRequest(fake({ headers: { 'x-tag': ['a', 'b'] }, method: 'GET', url: '/' }));
    expect(request.headers.get('x-tag')).toBe('a, b');
  });
});

describe('сервер на node:http', () => {
  it('страница с data доезжает разметкой вместе с entry', async () => {
    const node = await serve({ handler: createHandler({ entry: '/src/index.ts', routes: ROUTES }) });
    try {
      const response = await fetch(`${node.url}/`);
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
      const doc = await response.text();
      expect(doc).toContain('дом</h1>');
      expect(doc).toContain('<script type="module" src="/src/index.ts"></script>');
    } finally {
      await node.close();
    }
  });

  it('тело POST читается loader-ом, и его кука уходит ответом', async () => {
    const node = await serve({ handler: createHandler({ routes: ROUTES }) });
    try {
      const response = await fetch(`${node.url}/`, {
        body: JSON.stringify({ name: 'recipe' }),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
      });
      expect(response.status).toBe(200);
      expect(response.headers.getSetCookie()).toContain('seen=recipe; Path=/');
      expect(await response.text()).toContain('recipe</h1>');
    } finally {
      await node.close();
    }
  });

  it('две set-cookie остаются двумя', async () => {
    const node = await serve({ handler: createHandler({ routes: ROUTES }) });
    try {
      const response = await fetch(`${node.url}/lost`);
      expect(response.headers.getSetCookie()).toEqual(['a=1; Path=/', 'b=2; Path=/lost']);
    } finally {
      await node.close();
    }
  });

  it('HEAD отдаёт заголовки без тела', async () => {
    const node = await serve({ handler: createHandler({ routes: ROUTES }) });
    try {
      const response = await fetch(`${node.url}/`, { method: 'HEAD' });
      expect(response.status).toBe(200);
      expect(response.headers.get('content-type')).toBe('text/html; charset=utf-8');
      expect(await response.text()).toBe('');
    } finally {
      await node.close();
    }
  });

  it('`?mote=data` через сокет отдаёт карту вместо разметки, POST — после записи (8.5)', async () => {
    const node = await serve({ handler: createHandler({ routes: ROUTES }) });
    try {
      const asked = await fetch(`${node.url}/?mote=data`);
      expect(asked.headers.get('content-type')).toBe('application/json; charset=utf-8');
      expect(asked.headers.get('cache-control')).toBe('no-store');
      expect(await asked.json()).toEqual({ 'page:/': {} });

      const written = await fetch(`${node.url}/?mote=data`, {
        body: JSON.stringify({ name: 'паста' }),
        headers: { 'content-type': 'application/json' },
        method: 'POST',
      });
      expect(written.status).toBe(200);
      expect(await written.json()).toEqual({ 'page:/': { name: 'паста' } });
      expect(written.headers.getSetCookie()).toContain(`seen=${seen('паста')}; Path=/`);
    } finally {
      await node.close();
    }
  });

  it('несовпавший url — 404, а не висящий запрос', async () => {
    const node = await serve({ handler: createHandler({ routes: ROUTES }) });
    try {
      const response = await fetch(`${node.url}/nowhere`);
      expect(response.status).toBe(404);
      expect(await response.text()).toBe('Not Found');
      // Вопрос о данных на неизвестный путь остаётся вопросом к проекту: 404 есть и здесь (8.5).
      const asked = await fetch(`${node.url}/nowhere?mote=data`);
      expect(asked.status).toBe(404);
      expect(await asked.text()).toBe('Not Found');
    } finally {
      await node.close();
    }
  });

  it('брошенное исключение — 500', async () => {
    const node = await serve({
      handler() {
        throw new Error('нет базы');
      },
    });
    try {
      const response = await fetch(`${node.url}/`);
      expect(response.status).toBe(500);
      expect(await response.text()).toBe('Internal Server Error');
    } finally {
      await node.close();
    }
  });

  it('брошенный Response остаётся ответом', async () => {
    const node = await serve({
      handler() {
        throw new Response('нужен вход', { headers: { 'x-why': 'auth' }, status: 401 });
      },
    });
    try {
      const response = await fetch(`${node.url}/`);
      expect([response.status, response.headers.get('x-why'), await response.text()]).toEqual([
        401,
        'auth',
        'нужен вход',
      ]);
    } finally {
      await node.close();
    }
  });

  it('тело, которое никто не прочитал, не рвёт соединение', async () => {
    // Guard отвечает до чтения формы: 64 КБ тела остаются непрочитанными, и их надо слить в сокет.
    const node = await serve({ handler: async () => new Response('нет', { status: 401 }) });
    try {
      const first = await fetch(node.url, {
        body: 'x'.repeat(64 * 1024),
        headers: { 'content-type': 'text/plain' },
        method: 'POST',
      });
      expect(first.status).toBe(401);
      expect(await first.text()).toBe('нет');
      const again = await fetch(node.url);
      expect(again.status).toBe(401);
      expect(await again.text()).toBe('нет');
    } finally {
      await node.close();
    }
  });

  it('порт 0 даёт живой url, close() освобождает его', async () => {
    const node = await serve({ handler: async () => new Response('ок') });
    expect(node.url).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
    expect(await (await fetch(node.url)).text()).toBe('ок');
    await node.close();
    await expect(fetch(node.url)).rejects.toThrow();
  });

  it('createNodeHandler — готовый listener для чужого сервера', async () => {
    const { createServer } = await import('node:http');
    const server = createServer(createNodeHandler(async () => new Response('и так сойдёт', { status: 202 })));
    await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
    const address = server.address();
    const port = typeof address === 'object' && address !== null ? address.port : 0;
    try {
      const response = await fetch(`http://127.0.0.1:${port}/`);
      expect([response.status, await response.text()]).toEqual([202, 'и так сойдёт']);
    } finally {
      await new Promise<void>((resolve) =>
        server.close(() => {
          resolve();
        }),
      );
    }
  });
});

describe('отдача папки сборки', () => {
  afterAll(() => {
    // `secret.txt` написан рядом с папкой: стираем `tmp` целиком, а не только projects внутри неё.
    rmSync(path.join(TMP, '..'), { force: true, recursive: true });
  });

  it('чанк с хэшем отдаётся с immutable, и обработчика не спрашивают', async () => {
    let asked = 0;
    const node = await serve({
      assets: bundle(),
      async handler() {
        asked += 1;
        return new Response('документ');
      },
    });
    try {
      const response = await fetch(`${node.url}/assets/index-KrnxlJLW.js`);
      expect([response.status, response.headers.get('content-type')]).toEqual([200, 'text/javascript; charset=utf-8']);
      expect(await response.text()).toBe('console.log("гидратация");');
      expect(response.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      expect(asked).toBe(0);
      // Лист собрался под таким же именем с хэшем — правило то же: его можно держать год.
      const sheet = await fetch(`${node.url}/assets/index-fTnR5-cQ.css`);
      expect(sheet.headers.get('content-type')).toBe('text/css; charset=utf-8');
      expect(sheet.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
      const plain = await fetch(`${node.url}/robots.txt`);
      expect([await plain.text(), plain.headers.get('cache-control')]).toEqual(['User-agent: *', 'no-cache']);
    } finally {
      await node.close();
    }
  });

  it('документ остаётся ответом обработчика, даже когда файл лежит рядом', async () => {
    const node = await serve({
      assets: bundle(),
      handler: async () =>
        new Response('<h1>страница</h1>', { headers: { 'content-type': 'text/html; charset=utf-8' } }),
    });
    try {
      const response = await fetch(`${node.url}/index.html`);
      expect(await response.text()).toBe('<h1>страница</h1>');
      // И `/` остаётся документом: папка сборки не подменяет таблицу маршрутов.
      const root = await fetch(`${node.url}/`);
      expect(await root.text()).toBe('<h1>страница</h1>');
    } finally {
      await node.close();
    }
  });

  it('файла нет, ищи скрытый сегмент или выход из папки — отвечает обработчик', async () => {
    let asked = 0;
    const node = await serve({
      assets: bundle(),
      async handler(request) {
        asked += 1;
        return new Response(`нет: ${new URL(request.url).pathname}`, { status: 404 });
      },
    });
    try {
      expect(await (await fetch(`${node.url}/assets/nope-Abc12345.js`)).text()).toBe('нет: /assets/nope-Abc12345.js');
      // Манифест сборки — заметка о внутренней кухне, а не ресурс сайта (8).
      expect((await fetch(`${node.url}/.vite/manifest.json`)).status).toBe(404);
      expect((await fetch(`${node.url}/%2e%2e/secret.txt`)).status).toBe(404);
      expect(asked).toBe(3);
    } finally {
      await node.close();
    }
  });

  it('второй запрос с if-modified-since получает 304 без тела', async () => {
    const node = await serve({ assets: bundle(), handler: async () => new Response('документ') });
    try {
      const first = await fetch(`${node.url}/robots.txt`);
      const modified = first.headers.get('last-modified');
      expect(modified).toBeTruthy();
      expect(await first.text()).toBe('User-agent: *');
      const again = await fetch(`${node.url}/robots.txt`, { headers: { 'if-modified-since': modified! } });
      expect([again.status, await again.text()]).toEqual([304, '']);
    } finally {
      await node.close();
    }
  });

  it('HEAD получает заголовки файла и ничего больше', async () => {
    const node = await serve({ assets: bundle(), handler: async () => new Response('документ') });
    try {
      const head = await fetch(`${node.url}/robots.txt`, { method: 'HEAD' });
      expect(head.status).toBe(200);
      expect(head.headers.get('content-length')).toBe(String('User-agent: *'.length));
      expect(await head.text()).toBe('');
    } finally {
      await node.close();
    }
  });

  it('createAssetReader — та же функция для сервера, который собран на createNodeHandler', async () => {
    const read = createAssetReader(bundle());
    const hit = await read(new Request('http://mote.local/robots.txt'));
    expect([hit?.status, await hit?.text()]).toEqual([200, 'User-agent: *']);
    // Чужой url — `null`, то есть «спроси обработчика», а не 404 от читателя.
    expect(await read(new Request('http://mote.local/about'))).toBeNull();
    expect(await read(new Request('http://mote.local/index.html'))).toBeNull();
  });
});

describe('sendNodeResponse', () => {
  it('пишет статус, заголовки и тело в поток ответа', async () => {
    const chunks: Buffer[] = [];
    const sink = new Writable({
      write(chunk: Buffer, _encoding, done) {
        chunks.push(chunk);
        done();
      },
    });
    const head: Array<[number, string | undefined, Record<string, unknown>]> = [];
    const res = Object.assign(sink, {
      writeHead(status: number, text: string | undefined, headers: Record<string, unknown>) {
        head.push([status, text, headers]);
        return res;
      },
    }) as unknown as ServerResponse;

    await sendNodeResponse(
      fake({ method: 'GET' }),
      res,
      new Response('текст', { headers: { 'x-page': 'one' }, status: 201, statusText: 'Created' }),
    );
    expect(head[0]![0]).toBe(201);
    expect(head[0]![1]).toBe('Created');
    expect(head[0]![2]).toMatchObject({ 'x-page': 'one' });
    expect(Buffer.concat(chunks).toString()).toBe('текст');
  });
});
