import { describe, expect, it, vi } from 'vitest';

import { computed, effect, signal } from '../../src/signals/index.js';

describe('signal', () => {
  it('отдаёт значение и принимает запись', () => {
    const count = signal(0);
    expect(count.get()).toBe(0);
    count.set(5);
    expect(count.get()).toBe(5);
  });

  it('update считает от текущего значения', () => {
    const count = signal(10);
    count.update((n) => n / 2);
    expect(count.get()).toBe(5);
  });

  it('равная запись не трогает подписчиков', () => {
    const count = signal(1);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(count.get());
    });
    expect(runs).toHaveBeenCalledTimes(1);
    count.set(1);
    expect(runs).toHaveBeenCalledTimes(1);
  });

  it('сравнивает через Object.is: NaN совпадает с NaN, но 0 не совпадает с -0', () => {
    const nan = signal(Number.NaN);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(nan.get());
    });
    nan.set(Number.NaN);
    expect(runs).toHaveBeenCalledTimes(1);

    const zero = signal(0);
    zero.set(-0);
    expect(Object.is(zero.peek(), -0)).toBe(true);
  });

  it('peek читает без подписки', () => {
    const count = signal(0);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(count.peek());
    });
    expect(runs).toHaveBeenCalledTimes(1);
    count.set(1);
    expect(runs).toHaveBeenCalledTimes(1);
    expect(count.peek()).toBe(1);
  });

  it('новое содержимое под новой ссылкой — изменение', () => {
    const list = signal<number[]>([1]);
    const same = list.peek();
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(list.get().length);
    });

    list.set([...same, 2]);
    expect(runs).toHaveBeenCalledTimes(2);

    // Тот же массив тем же объектом — ничего не считается.
    list.set(list.peek());
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('несколько подписчиков получают одно значение', () => {
    const source = signal('a');
    const upper = computed(() => source.get().toUpperCase());
    const first = vi.fn<(...args: unknown[]) => void>();
    const second = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      first(upper.get());
    });
    effect(() => {
      second(source.get());
    });

    source.set('b');
    expect(first).toHaveBeenLastCalledWith('B');
    expect(second).toHaveBeenLastCalledWith('b');
  });
});
