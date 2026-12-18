// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from 'vitest';

import { createRouter, hotRoutes, readCurrentRouter } from '../../src/router/index.js';

import type { RouteRecord } from '../../src/router/matcher.js';

const NEW = {
  state: () => ({ hits: 0 }),
  template: '<article><h2>новая</h2><p>{hits}</p><button type="button" onclick="{hits++}">+</button></article>',
};

/**
 * `hotRoutes` (8) — мост между пересобранным модулем таблицы и роутером, который уже показывает страницу.
 * Вызывается из тела модуля, значит не имеет права ни бросить, ни отклониться: у генератора нет способа
 * дождаться ответа.
 */
const OLD = {
  state: () => ({ hits: 0 }),
  template: '<article><p>{hits}</p><button type="button" onclick="{hits++}">+</button></article>',
};

const table = (component: unknown): RouteRecord[] => [{ component, path: '/blog/[slug]' }];

async function boot(component: unknown) {
  const holder = document.createElement('div');
  document.body.appendChild(holder);
  const router = createRouter({ container: holder, routes: table(component) });
  await router.start({ state: false, url: '/blog/one' });
  return { holder, router };
}

function clickEvent(): Event {
  const event = new window.Event('click', { bubbles: true, cancelable: true });
  Object.defineProperty(event, 'button', { value: 0 });
  return event;
}

afterEach(() => {
  document.body.innerHTML = '';
});

describe('hotRoutes', () => {
  it('живой роутер пересобирает страницу из новой таблицы', async () => {
    const { holder, router } = await boot(OLD);
    holder.querySelector('button')!.dispatchEvent(clickEvent());
    expect(holder.querySelector('p')!.textContent).toBe('1');

    await expect(hotRoutes(table(NEW))).resolves.toBe(true);

    expect(holder.querySelector('h2')!.textContent).toBe('новая');
    expect(holder.querySelector('p')!.textContent).toBe('1');
    expect(readCurrentRouter()).toBe(router);
  });

  it('без роутера — false, а не бросок', async () => {
    const { router } = await boot(OLD);
    // Тело таблицы выполняется и до `router.start`, и после `stop`: ни там, ни там бросать некому (5, 8).
    router.stop();
    expect(readCurrentRouter()).toBeNull();
    await expect(hotRoutes(table(NEW))).resolves.toBe(false);
  });

  it('несовпадающая таблица оставляет документ как был', async () => {
    const { holder } = await boot(OLD);
    const article = holder.querySelector('article')!;
    await expect(hotRoutes([{ component: NEW, path: '/' }])).resolves.toBe(false);
    expect(holder.querySelector('article')).toBe(article);
  });
});
