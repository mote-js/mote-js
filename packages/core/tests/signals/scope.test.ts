import { describe, expect, it, vi } from 'vitest';

import { isMoteError } from '../../src/err-code/index.js';
import { createScope, effect, onCleanup, signal } from '../../src/signals/index.js';

describe('scope', () => {
  it('dispose снимает эффекты, созданные в run', () => {
    const count = signal(0);
    const runs = vi.fn<(...args: unknown[]) => void>();
    const scope = createScope();

    scope.run(() =>
      effect(() => {
        runs(count.get());
      }),
    );
    count.set(1);
    expect(runs).toHaveBeenCalledTimes(2);

    scope.dispose();
    count.set(2);
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('колбэки onDispose исполняются в обратном порядке, дети — раньше', () => {
    const order: string[] = [];
    const scope = createScope();
    scope.onDispose(() => order.push('parent'));
    const child = scope.run(() => {
      const nested = createScope();
      nested.onDispose(() => order.push('child'));
      return nested;
    });

    child.dispose();
    scope.dispose();
    expect(order).toEqual(['child', 'parent']);
  });

  it('dispose родителя доходит до внуков', () => {
    const count = signal(0);
    const runs = vi.fn<(...args: unknown[]) => void>();
    const outer = createScope();

    outer.run(() => {
      const inner = createScope();
      inner.run(() =>
        effect(() => {
          runs(count.get());
        }),
      );
    });

    count.set(1);
    expect(runs).toHaveBeenCalledTimes(2);
    outer.dispose();
    count.set(2);
    expect(runs).toHaveBeenCalledTimes(2);
  });

  it('обращение к уничтоженному scope — ошибка', () => {
    const scope = createScope();
    scope.dispose();
    try {
      scope.run(() => 1);
      expect.unreachable('run на уничтоженном scope должен бросать');
    } catch (err) {
      expect(isMoteError(err) && err.code).toBe('E_DISPOSED');
    }
  });

  it('onDispose после dispose выполняется сразу, а не теряется', () => {
    const scope = createScope();
    scope.dispose();
    const fn = vi.fn<(...args: unknown[]) => void>();
    scope.onDispose(fn);
    expect(fn).toHaveBeenCalledTimes(1);
  });

  it('scope, созданный в теле эффекта, принадлежит этому прогону', () => {
    const count = signal(0);
    const disposed: number[] = [];
    const stop = effect(() => {
      const value = count.get();
      const scope = createScope();
      scope.onDispose(() => disposed.push(value));
    });

    count.set(1);
    expect(disposed).toEqual([0]);
    stop.dispose();
    expect(disposed).toEqual([0, 1]);
  });

  it('onCleanup вне вычисления и вне scope — ошибка', () => {
    expect(() => {
      onCleanup(() => {});
    }).toThrow(/E_NO_OWNER/);
  });

  it('dispose идемпотентен и отсоединяет от родителя', () => {
    const order: string[] = [];
    const parent = createScope();
    const child = parent.run(() => {
      const nested = createScope();
      nested.onDispose(() => order.push('nested'));
      return nested;
    });

    child.dispose();
    child.dispose();
    parent.dispose();
    expect(order).toEqual(['nested']);
  });
});
