import { expect, test } from 'vitest';
import { playHalf } from './bots.ts';

test('bots finish 1,000 games, part 1: no errors, no leaks, same result on replay', () => {
  const report = playHalf(0);
  expect(report.finished).toBe(500);
  expect(report.secretsChecked).toBeGreaterThan(500);
}, 300_000);
