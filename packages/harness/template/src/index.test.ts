import { checkGame, startTestGame } from '@kingdom-party/sdk/testing';
import { expect, test } from 'vitest';
import game, { SIDES } from './index.ts';

test('the bigger side wins', () => {
  const table = startTestGame({ game, players: 3 });
  table.move('p1', 'pick', 'sun');
  table.move('p2', 'pick', 'moon');
  table.move('p3', 'pick', 'moon');
  expect(table.view(null)).toMatchObject({ phase: 'reveal', winner: 'moon' });
  table.runTimers();
  expect(table.session.result).toEqual({
    kind: 'teams',
    winners: ['p2', 'p3'],
    losers: ['p1'],
  });
});

test('bots finish 500 games without errors, leaks or getting stuck', () => {
  const report = checkGame({
    game,
    games: 500,
    players: { min: 3, max: 8 },
    bot: ({ view, random }) =>
      view.phase === 'pick' && !view.yourPick ? { move: 'pick', data: random.pick(SIDES) } : null,
  });
  expect(report.finished).toBe(500);
});
