import { checkGame, startTestGame } from '@kingdom-party/sdk/testing';
import { describe, expect, test } from 'vitest';
import game from './index.ts';

const begin = (players = 4, config = {}) => startTestGame({ game, players, config });

describe('picking', () => {
  test('the lowest number picked by exactly one player wins', () => {
    const table = begin();
    table.move('p1', 'pick', 1);
    table.move('p2', 'pick', 1);
    table.move('p3', 'pick', 2);
    table.move('p4', 'pick', 5);
    expect(table.view(null)).toMatchObject({ phase: 'reveal', winner: 'p3' });
    table.runTimers();
    expect(table.session.result).toEqual({
      kind: 'ranked',
      ranks: [
        { seat: 'p1', rank: 2 },
        { seat: 'p2', rank: 2 },
        { seat: 'p3', rank: 1 },
        { seat: 'p4', rank: 2 },
      ],
    });
  });

  test('nobody wins when every number is shared', () => {
    const table = begin();
    for (const seat of ['p1', 'p2']) table.move(seat, 'pick', 1);
    for (const seat of ['p3', 'p4']) table.move(seat, 'pick', 2);
    expect(table.view(null)).toMatchObject({ phase: 'reveal', winner: null });
  });

  test('a player may change their pick until everyone has picked', () => {
    const table = begin(2);
    table.move('p1', 'pick', 9);
    table.move('p1', 'pick', 1);
    table.move('p2', 'pick', 2);
    expect(table.view(null)).toMatchObject({ winner: 'p1' });
  });

  test('a number above the limit is ignored', () => {
    const table = begin(4, { highest: 5 });
    table.move('p1', 'pick', 6);
    expect(table.view('p1')).toMatchObject({ phase: 'pick', yourPick: null });
  });

  test('time running out reveals with the picks made so far', () => {
    const table = begin();
    table.move('p1', 'pick', 7);
    table.advance(29_999);
    expect(table.view(null).phase).toBe('pick');
    table.advance(1);
    expect(table.view(null)).toMatchObject({ phase: 'reveal', winner: 'p1' });
  });

  test('removing the last undecided player moves the game on', () => {
    const table = begin(3);
    table.move('p1', 'pick', 1);
    table.move('p2', 'pick', 2);
    table.send({ type: 'removePlayer', seat: 'p3' });
    expect(table.view(null)).toMatchObject({ phase: 'reveal', winner: 'p1' });
  });
});

describe('secrecy', () => {
  test('no viewer but the picker can tell which number was picked', () => {
    const viewsAfter = (pick: number) => {
      const table = begin();
      table.move('p1', 'pick', pick);
      return [null, 'p2', 'p3', 'p4'].map((viewer) => table.frame(viewer));
    };
    const first = viewsAfter(1);
    for (let pick = 2; pick <= 10; pick++) expect(viewsAfter(pick)).toEqual(first);
  });

  test('the picker sees their own number', () => {
    const table = begin();
    table.move('p1', 'pick', 4);
    expect(table.view('p1')).toMatchObject({ yourPick: 4 });
  });
});

test('bots finish 1,000 games: no errors, no leaks, same result on replay and after reloading', () => {
  const report = checkGame({
    game,
    games: 1000,
    players: { min: 3, max: 8 },
    configs: [{}, { highest: 3 }, { highest: 50 }],
    bot: ({ view, random }) =>
      view.phase === 'pick' && view.yourPick === null
        ? { move: 'pick', data: random.int(1, view.highest) }
        : null,
  });
  expect(report.finished).toBe(1000);
  expect(report.secretsChecked).toBeGreaterThan(1000);
});
