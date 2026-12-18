import { describe, expect, it, vi } from 'vitest';

import { batch, computed, effect, signal } from '../../src/signals/index.js';

describe('batch', () => {
  it('несколько записей — один прогон эффекта', () => {
    const first = signal(1);
    const second = signal(2);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(first.get() + second.get());
    });

    batch(() => {
      first.set(10);
      second.set(20);
    });

    expect(runs).toHaveBeenCalledTimes(2);
    expect(runs).toHaveBeenLastCalledWith(30);
  });

  it('промежуточные значения наружу не видны', () => {
    const seen: number[] = [];
    const first = signal(1);
    const second = signal(2);
    const sum = computed(() => first.get() + second.get());
    effect(() => {
      seen.push(sum.get());
    });

    batch(() => {
      first.set(5);
      // Чтение внутри batch уже отдаёт новую запись — эффект при этом ещё не исполнялся.
      expect(first.get()).toBe(5);
      expect(seen).toEqual([3]);
      second.set(5);
    });

    expect(seen).toEqual([3, 10]);
  });

  it('вложенный batch ждёт внешнего', () => {
    const count = signal(0);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(count.get());
    });

    batch(() => {
      count.set(1);
      batch(() => {
        count.set(2);
      });
      expect(runs).toHaveBeenCalledTimes(1);
    });

    expect(runs).toHaveBeenCalledTimes(2);
    expect(runs).toHaveBeenLastCalledWith(2);
  });

  it('возвращает значение функции', () => {
    const count = signal(1);
    const result = batch(() => {
      count.set(2);
      return count.get() * 10;
    });
    expect(result).toBe(20);
  });

  it('эффект, созданный внутри batch, выполняется сразу', () => {
    const count = signal(7);
    const runs = vi.fn<(...args: unknown[]) => void>();
    batch(() => {
      effect(() => {
        runs(count.get());
      });
      count.set(8);
    });
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('исключение не откатывает записи и не оставляет очередь без исполнения', () => {
    const count = signal(0);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(count.get());
    });

    expect(() =>
      batch(() => {
        count.set(1);
        throw new Error('body failed');
      }),
    ).toThrow('body failed');

    // Запись сделана, эффекты исполнены: batch группирует, но не транзакционен.
    expect(count.get()).toBe(1);
    expect(runs).toHaveBeenCalledTimes(2);
  });
});
