import { describe, expect, it } from 'vitest';

import { MoteError } from '../../src/err-code/index.js';
import { createCookieJar, parseCookies, serializeCookie } from '../../src/server/cookies.js';

/**
 * Куки запроса (6): один взгляд на заголовок `Cookie` и одно место для записи. Важнее всего здесь две вещи —
 * запись не отправляется сразу, а собирается, потому что ответом может оказаться редирект loader'а, и
 * чтение прощает чужую ошибку в заголовке, а не ломает страницу.
 */
const code = (run: () => unknown): string => {
  try {
    run();
  } catch (err) {
    return err instanceof MoteError ? err.code : `не MoteError: ${String(err)}`;
  }
  return 'броска не было';
};

describe('parseCookies', () => {
  it('пары разделяются точкой с запятой, значение остаётся как написано', () => {
    const jar = parseCookies('session=abc123; theme=dark');
    expect([...jar]).toEqual([
      ['session', 'abc123'],
      ['theme', 'dark'],
    ]);
  });

  it('кавычки снимаются, `=` внутри значения не разделяет пару', () => {
    const jar = parseCookies('a="x y"; b=1=2');
    expect(jar.get('a')).toBe('x y');
    expect(jar.get('b')).toBe('1=2');
  });

  it('атрибуты сервера и пустые пары — не куки приложения', () => {
    const jar = parseCookies('$Path=/; $=x; =y; c=1');
    expect([...jar.keys()]).toEqual(['c']);
  });

  it('пустой заголовок — пустое чтение, а не бросок', () => {
    expect(parseCookies(null).size).toBe(0);
    expect(parseCookies('').size).toBe(0);
  });

  it('первое значение побеждает: дважды присланная кука читается однажды', () => {
    expect(parseCookies('a=1; a=2').get('a')).toBe('1');
  });
});

describe('serializeCookie', () => {
  it('атрибуты идут в порядке заголовка, Path по умолчанию — корень', () => {
    expect(serializeCookie('a', '1')).toBe('a=1; Path=/');
    const expires = new Date(Date.UTC(2026, 0, 1, 0, 0, 0));
    expect(
      serializeCookie('s', 'x', {
        domain: 'example.com',
        expires,
        httpOnly: true,
        maxAge: 60,
        partitioned: true,
        path: '/admin',
        sameSite: 'lax',
        secure: true,
      }),
    ).toBe(
      's=x; Max-Age=60; Expires=Thu, 01 Jan 2026 00:00:00 GMT; Domain=example.com; Path=/admin; Secure; HttpOnly; SameSite=lax; Partitioned',
    );
  });

  it('имя и значение, которых заголовок не вынесет, называются сразу', () => {
    expect(code(() => serializeCookie('плохое имя', '1'))).toBe('E_COOKIE_INVALID');
    expect(code(() => serializeCookie('a', 'два слова'))).toBe('E_COOKIE_INVALID');
    expect(code(() => serializeCookie('a', 'x;y'))).toBe('E_COOKIE_INVALID');
  });
});

describe('createCookieJar', () => {
  it('запись перечитывается в этом же запросе', () => {
    const jar = createCookieJar('session=old');
    jar.cookies.set('session', 'new');
    expect(jar.cookies.get('session')).toBe('new');
    expect(jar.dirty).toBe(true);
  });

  it('чтение до записи отдаёт запрос, а `all` соединяет то и другое', () => {
    const jar = createCookieJar('a=1; b=2');
    jar.cookies.set('c', '3');
    expect(jar.cookies.get('a')).toBe('1');
    expect(jar.cookies.all).toEqual({ a: '1', b: '2', c: '3' });
    expect(jar.cookies.has('нет')).toBe(false);
  });

  it('удаление пишет Max-Age=0 и прячет значение из чтения', () => {
    const jar = createCookieJar('session=abc');
    jar.cookies.delete('session', { path: '/admin' });
    expect(jar.cookies.get('session')).toBeUndefined();
    expect(jar.cookies.all).toEqual({});
    expect(jar.headers()).toEqual(['session=; Max-Age=0; Path=/admin']);
  });

  it('несколько записей идут в порядке записи, чистый запрос — без заголовков', () => {
    const jar = createCookieJar('a=1');
    expect(jar.dirty).toBe(false);
    expect(jar.headers()).toEqual([]);
    jar.cookies.set('b', '2');
    jar.cookies.set('a', '3', { httpOnly: true });
    expect(jar.headers()).toEqual(['b=2; Path=/', 'a=3; Path=/; HttpOnly']);
  });

  it('плохое значение называется в момент записи, а не при ответе (8.5)', () => {
    // Иначе броска дождётся уже собранный ответ, которого `onError` проекта не увидит.
    const jar = createCookieJar('');
    expect(
      code(() => {
        jar.cookies.set('seen', 'два слова');
      }),
    ).toBe('E_COOKIE_INVALID');
    expect(
      code(() => {
        jar.cookies.delete('плохое имя');
      }),
    ).toBe('E_COOKIE_INVALID');
    expect(jar.dirty).toBe(false);
  });
});
