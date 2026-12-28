import { expect, test } from 'vitest';
import { PLANNED, villageWins } from './test-support/balance.ts';

test.each(PLANNED)(
  'the Balanced set for %i players is about as fair as the rules say: %i%%',
  (players, planned) => {
    expect(Math.abs(villageWins(players, 3000) - planned)).toBeLessThan(5);
  },
  300_000,
);
