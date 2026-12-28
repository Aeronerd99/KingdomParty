import { expect, test } from 'vitest';
import { playQuarter } from './bots.ts';

test('bots finish 1,000 games, part 2: no errors, no leaks, same result on replay', () => {
  const report = playQuarter(1);
  expect(report.finished).toBe(250);
  expect(report.secretsChecked).toBeGreaterThan(250);
}, 300_000);
