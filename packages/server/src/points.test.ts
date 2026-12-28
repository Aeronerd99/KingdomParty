import { expect, test } from 'vitest';
import { pointsFor } from './points.ts';

test('ranked games pay 5, 3, 2, then 1, and ties share the higher rank', () => {
  const ranks = [1, 1, 3, 4, 9].map((rank, i) => ({ seat: `s${i}`, rank }));
  expect(pointsFor({ kind: 'ranked', ranks })).toEqual({ s0: 5, s1: 5, s2: 2, s3: 1, s4: 1 });
  expect(pointsFor({ kind: 'ranked', ranks: [{ seat: 'a', rank: 2, bonus: 2 }] })).toEqual({
    a: 5,
  });
});

test('team games pay 5 to winners and 1 to losers, plus any bonus', () => {
  const result = { kind: 'teams' as const, winners: ['a', 'b'], losers: ['c'], bonus: { a: 1 } };
  expect(pointsFor(result)).toEqual({ a: 6, b: 5, c: 1 });
});
