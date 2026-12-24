// Серверная половина страницы блога (6): её видит только таблица `mote:routes/server`.
// Фикстура не импортирует пакет — плагину важен сам факт файла рядом с `index.html`.
const load = async ({ query }: { query: URLSearchParams }) => ({
  posts: [
    { slug: 'one', title: 'Первый' },
    { slug: 'two', title: 'Второй' },
  ].filter((post) => !query.get('only') || post.slug === query.get('only')),
});

export { load };
