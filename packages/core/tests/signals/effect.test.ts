import { describe, expect, it, vi } from 'vitest';

import { effect, onCleanup, signal, untrack } from '../../src/signals/index.js';

import type { Effect } from '../../src/signals/index.js';

describe('effect', () => {
  it('выполняется сразу и при изменении зависимости', () => {
    const count = signal(0);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(count.get());
    });

    expect(runs).toHaveBeenCalledTimes(1);
    count.set(1);
    expect(runs).toHaveBeenCalledTimes(2);
    expect(runs).toHaveBeenLastCalledWith(1);
  });

  it('отмена прошлого прогона идёт перед следующим и при dispose', () => {
    const order: string[] = [];
    const count = signal(0);
    const stop = effect(() => {
      const value = count.get();
      order.push(`run ${value}`);
      return () => order.push(`cleanup ${value}`);
    });

    count.set(1);
    stop.dispose();
    expect(order).toEqual(['run 0', 'cleanup 0', 'run 1', 'cleanup 1']);
  });

  it('onCleanup регистрирует отмену в том же месте', () => {
    const seen: string[] = [];
    const count = signal(0);
    const stop = effect(() => {
      onCleanup(() => seen.push('cancel'));
      seen.push(`run ${count.get()}`);
    });

    count.set(1);
    stop.dispose();
    expect(seen).toEqual(['run 0', 'cancel', 'run 1', 'cancel']);
  });

  it('подписывается только на прочитанную ветку', () => {
    const useFirst = signal(true);
    const first = signal(1);
    const second = signal(2);
    const seen: number[] = [];
    effect(() => {
      seen.push(useFirst.get() ? first.get() : second.get());
    });

    second.set(20);
    expect(seen).toEqual([1]);
    useFirst.set(false);
    expect(seen).toEqual([1, 20]);
    first.set(10);
    expect(seen).toEqual([1, 20]);
    second.set(200);
    expect(seen).toEqual([1, 20, 200]);
  });

  it('вложенный эффект умирает вместе с прогоном родителя', () => {
    const outer = signal(0);
    const inner = signal('x');
    const runs: string[] = [];
    const stop = effect(() => {
      const level = outer.get();
      effect(() => {
        runs.push(`${level}${inner.get()}`);
      });
    });

    outer.set(1);
    // Старый вложенный эффект снят вместе с прогоном родителя — иначе на inner было бы по два прогона.
    inner.set('y');
    expect(runs).toEqual(['0x', '1x', '1y']);

    stop.dispose();
    inner.set('z');
    expect(runs).toEqual(['0x', '1x', '1y']);
  });

  it('dispose отписывает и повторяется безопасно', () => {
    const count = signal(0);
    let runs = 0;
    const stop = effect(() => {
      runs++;
      count.get();
    });

    stop.dispose();
    stop.dispose();
    count.set(1);
    expect(runs).toBe(1);
  });

  it('эффект без зависимостей выполняется один раз', () => {
    const runs = vi.fn<(...args: unknown[]) => void>();
    const count = signal(0);
    effect(runs);
    count.set(1);
    expect(runs).toHaveBeenCalledTimes(1);
  });

  it('untrack читает значение без подписки', () => {
    const count = signal(0);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(untrack(() => count.get()));
    });

    count.set(1);
    expect(runs).toHaveBeenCalledTimes(1);
    expect(runs).toHaveBeenCalledWith(0);
  });

  it('эффект, который пишет сам себе, останавливается ошибкой, а не зависанием', () => {
    const count = signal(0);
    let looping = false;
    const stop: Effect = effect(() => {
      const seen = count.get();
      if (looping) {
        count.set(seen + 1);
      }
    });

    looping = true;
    expect(() => {
      count.set(count.get() + 1);
    }).toThrow(/E_EFFECT_LOOP/);
    // Узел остался помеченным: снимаем его, иначе следующая сборка очереди повторит цикл.
    stop.dispose();
  });
});
