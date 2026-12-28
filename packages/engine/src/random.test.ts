import { expect, test } from 'vitest';
import { createRandom } from './random.ts';

test('the same seed gives the same rolls, and a saved position continues them', () => {
  const first = createRandom(42);
  const second = createRandom(42);
  const rolls = Array.from({ length: 5 }, () => first.next());
  expect(Array.from({ length: 5 }, () => second.next())).toEqual(rolls);
  expect(createRandom(first.position).next()).toBe(second.next());
  expect(createRandom(43).next()).not.toBe(rolls[0]);
});

test('int covers its whole range about evenly', () => {
  const random = createRandom(1);
  const counts = new Map<number, number>();
  for (let i = 0; i < 60_000; i++) {
    const roll = random.int(1, 6);
    counts.set(roll, (counts.get(roll) ?? 0) + 1);
  }
  expect([...counts.keys()].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  for (const count of counts.values()) expect(Math.abs(count - 10_000)).toBeLessThan(500);
});

test('shuffle keeps every item, leaves the original alone and is fair', () => {
  const random = createRandom(1);
  const items = ['a', 'b', 'c'];
  const orders = new Map<string, number>();
  for (let i = 0; i < 60_000; i++) {
    const order = random.shuffle(items).join('');
    orders.set(order, (orders.get(order) ?? 0) + 1);
  }
  expect(items).toEqual(['a', 'b', 'c']);
  expect(orders.size).toBe(6);
  for (const count of orders.values()) expect(Math.abs(count - 10_000)).toBeLessThan(500);
});

test('picking from an empty list is an error', () => {
  expect(() => createRandom(1).pick([])).toThrow(/empty/);
});
