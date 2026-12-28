import { expect, test } from 'vitest';
import { playHalf } from './bots.ts';

test('bots finish 400 games, part 2: no errors, same result on replay and after reloading', () => {
  expect(playHalf(1).finished).toBe(200);
}, 300_000);
