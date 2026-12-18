/**
 * Страницы проекта для 404 и 500 (9).
 *
 * Обе — обычный `Response` с полным документом, который отдаёт и `createHandler`, и статический экспорт: у
 * обработчика есть `notFound`/`onError`, у `ssg` — те же две опции, и одно решение на обоих берегах дешевле,
 * чем две страницы, которые разошлись.
 *
 * Файл намеренно ничего не импортирует из проекта: его читает и `scripts/build.ts`, который идёт сквозь
 * type-stripping node, где `./config.js` не разрешается в `config.ts`. Поэтому стили здесь свои, короткие, —
 * страница ошибки не должна зависеть от бандля, который как раз и мог не собраться.
 */
/** Символы, которые разметка читает только как сущности. */
const ESCAPED = new Map([
  ['"', '&quot;'],
  ['&', '&amp;'],
  ['<', '&lt;'],
  ['>', '&gt;'],
]);

const SHELL = `
  :root { color-scheme: light dark; --ink: #26221d; --soft: #6c655c; --line: #e2dbd0; --accent: #b4552b; }
  body { margin: 0; font: 16px/1.6 system-ui, sans-serif; color: var(--ink); background: #fbf8f3; }
  main { max-width: 42rem; margin: 6rem auto; padding: 0 1.25rem; }
  h1 { font-size: 2.4rem; margin: 0 0 .4rem; }
  p { color: var(--soft); }
  code { background: #efe9df; padding: .1rem .35rem; border-radius: 4px; }
  a { color: var(--accent); }
  pre { background: #1d1a16; color: #f4ede2; padding: 1rem; overflow: auto; font-size: .8rem; border-radius: 8px; }
`;

function answer(title: string, body: string, status: number): Response {
  return new Response(document(title, body), {
    headers: { 'content-type': 'text/html; charset=utf-8' },
    status,
  });
}

function document(title: string, body: string): string {
  return `<!doctype html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>${text(title)}</title>
<style>${SHELL}</style>
</head>
<body>
<main>
${body}
</main>
</body>
</html>
`;
}

/**
 * Что-то бросило по дороге: loader, middleware, страница.
 *
 * Стек показывается только когда его просит dev-сервер (`isStackShown`): production-ответ не должен выдавать
 * внутренности проекта тому, кто просто открыл страницу.
 */
export function errorPage(error: unknown, context: { url: string }, isStackShown = false): Response {
  const stack = error instanceof Error ? (error.stack ?? error.message) : String(error);
  return answer(
    'На сайте ошибка — Моте кулинарный',
    `<h1>Не получилось</h1>
<p>Страница <code>${text(context.url)}</code> ответила ошибкой. Мы уже знаем: попробуйте обновить через минуту.</p>
${isStackShown ? `<pre>${text(stack)}</pre>` : ''}`,
    500,
  );
}

/** Адреса нет в таблице страниц. */
export function notFoundPage(context: { url: string }): Response {
  return answer(
    'Страница не найдена — Моте кулинарный',
    `<h1>Такой страницы нет</h1>
<p><code>${text(context.url)}</code> — адрес, которого нет в списке страниц. Возможно, рецепт удалён или ссылку набрали с опечаткой.</p>
<p><a href="/">На главную</a> · <a href="/recipes">Все рецепты</a></p>`,
    404,
  );
}

/** Текст в разметке: страница ошибки печатает и адрес, и стек — их набрал не тот, кто пишет сайт. */
function text(value: string): string {
  return value.replaceAll(/[&<>"]/g, (ch) => ESCAPED.get(ch) ?? ch);
}
