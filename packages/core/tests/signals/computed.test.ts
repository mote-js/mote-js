import { describe, expect, it, vi } from 'vitest';

import { isMoteError } from '../../src/err-code/index.js';
import { batch, computed, effect, signal } from '../../src/signals/index.js';

describe('computed', () => {
  it('ленив: до первого чтения тело не выполняется', () => {
    const body = vi.fn(() => 1);
    const lazy = computed(body);
    expect(body).not.toHaveBeenCalled();
    expect(lazy.get()).toBe(1);
    expect(body).toHaveBeenCalledTimes(1);
  });

  it('мемоизирован: повторное чтение без изменений не пересчитывает', () => {
    const body = vi.fn(() => 2);
    const doubled = computed(body);
    doubled.get();
    doubled.get();
    doubled.peek();
    expect(body).toHaveBeenCalledTimes(1);
  });

  it('пересчитывается после изменения зависимости', () => {
    const count = signal(2);
    const doubled = computed(() => count.get() * 2);
    expect(doubled.get()).toBe(4);
    count.set(3);
    expect(doubled.get()).toBe(6);
  });

  it('цепочка computed в batch считается один раз', () => {
    const a = signal(1);
    const b = signal(1);
    const first = vi.fn(() => a.get() + b.get());
    const sum = computed(first);
    const second = vi.fn(() => sum.get() * 2);
    const scaled = computed(second);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(scaled.get());
    });

    expect(runs).toHaveBeenLastCalledWith(4);

    batch(() => {
      a.set(10);
      b.set(20);
    });

    // Обе зависимости изменились одним batch — каждый узел пересчитан ровно один раз.
    expect(runs).toHaveBeenCalledTimes(2);
    expect(runs).toHaveBeenLastCalledWith(60);
    expect(first).toHaveBeenCalledTimes(2);
    expect(second).toHaveBeenCalledTimes(2);
  });

  it('ромб не даёт лишних прогонов', () => {
    const source = signal(1);
    const left = computed(() => source.get() + 1);
    const right = computed(() => source.get() * 2);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(left.get() + right.get());
    });

    expect(runs).toHaveBeenCalledTimes(1);
    source.set(2);
    // Оба пути dirty, но проверка по версиям исполняет эффект один раз и финальным значением.
    expect(runs).toHaveBeenCalledTimes(2);
    expect(runs).toHaveBeenLastCalledWith(7);
  });

  it('то же производное значение не будит подписчиков', () => {
    const count = signal(1);
    const isPositive = vi.fn(() => count.get() > 0);
    const positive = computed(isPositive);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(positive.get());
    });

    expect(runs).toHaveBeenCalledTimes(1);
    count.set(2);
    // isPositive пересчитался в ту же `true`: вниз изменение не пошло.
    expect(runs).toHaveBeenCalledTimes(1);
    expect(isPositive).toHaveBeenCalledTimes(2);
    count.set(-1);
    expect(runs).toHaveBeenCalledTimes(2);
    expect(runs).toHaveBeenLastCalledWith(false);
  });

  it('подписывается только на прочитанную ветку', () => {
    const useLeft = signal(true);
    const left = signal('L');
    const right = signal('R');
    const picked = computed(() => (useLeft.get() ? left.get() : right.get()));
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(picked.get());
    });

    right.set('R2');
    expect(runs).toHaveBeenCalledTimes(1);
    useLeft.set(false);
    expect(runs).toHaveBeenLastCalledWith('R2');
    left.set('L2');
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('цикл в computed — ошибка, а не переполнение стека', () => {
    const box: { other?: { get(): number } } = {};
    const a = computed(() => box.other!.get() + 1);
    const b = computed(() => a.get());
    box.other = b;

    expect(() => a.get()).toThrow(/E_CYCLE_DETECTED/);
    // Тот же цикл с другой стороны: бросок идёт до того, как стек кончится.
    try {
      b.get();
      expect.unreachable('циклическое вычисление должно бросать');
    } catch (err) {
      expect(isMoteError(err) && err.code).toBe('E_CYCLE_DETECTED');
    }
  });

  it('peek внутри тела не добавляет зависимости', () => {
    const tracked = signal(1);
    const free = signal(1);
    const body = vi.fn(() => tracked.get() + free.peek());
    const sum = computed(body);
    const runs = vi.fn<(...args: unknown[]) => void>();
    effect(() => {
      runs(sum.get());
    });

    free.set(5);
    // peek внутри тела не подписывает вычисление, но значение уже учтено пересчётом tracked.
    expect(body).toHaveBeenCalledTimes(1);
    tracked.set(2);
    expect(sum.get()).toBe(7);
    expect(runs).toHaveBeenCalledTimes(2);
  });
});
