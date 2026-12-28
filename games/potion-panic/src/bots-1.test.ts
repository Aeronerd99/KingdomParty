import { expect, test } from 'vitest';
import { playHalf } from './bots.ts';

test('bots finish 400 games, part 1: no errors, same result on replay and after reloading', () => {
  expect(playHalf(0).finished).toBe(200);
}, 300_000);
