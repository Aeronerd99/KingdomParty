import { beforeEach, describe, expect, test } from 'vitest';
import { z } from 'zod';
import {
  dispatch,
  frameFor,
  memoryOf,
  restore,
  start,
  type GameDefinition,
  type Input,
  type Result,
  type Session,
} from './index.ts';

/** A toy game that records what the engine tells it. */
interface ToyState {
  step: string;
  log: string[];
  timers: { id: string; durationMs: number; adjustable?: boolean }[];
  out: string[];
  result: Result | null;
  roll: number;
}

const Tap = z.object({ value: z.number().int() });

function makeToy(overrides: Partial<GameDefinition> = {}): GameDefinition {
  const toy: GameDefinition<ToyState, object, z.ZodObject, { tap: typeof Tap }> = {
    manifest: {
      id: 'toy',
      version: '1.0.0',
      sdk: '^0.1.0',
      players: { min: 2, max: 4 },
      display: 'optional',
      lateJoin: 'allow',
      theme: 'castle-hall',
      summary: 'A toy.',
      minutes: 1,
    },
    config: z.object({}),
    moves: { tap: Tap },
    setup: (ctx) => ({
      step: 'one',
      log: [],
      timers: [{ id: 'one', durationMs: 1000, adjustable: true }],
      out: [],
      result: null,
      roll: ctx.random.int(1, 1_000_000),
    }),
    reduce(state, event, ctx) {
      const detail =
        event.type === 'timer'
          ? event.id
          : event.type === 'move'
            ? `${event.seat}=${event.data.value}`
            : event.type === 'command'
              ? event.command.name
              : event.type === 'stream'
                ? `${event.step}=${JSON.stringify(event.chunks)}`
                : event.seat;
      const next = { ...state, log: [...state.log, `${event.type}:${detail}@${ctx.now}`] };
      if (event.type !== 'timer') return { ...next, roll: ctx.random.int(1, 1_000_000) };
      if (event.id === 'one') {
        return {
          ...next,
          step: 'two',
          timers: [{ id: 'two', durationMs: 500 }],
          out: ['b'],
        };
      }
      return {
        ...next,
        step: 'over',
        timers: [],
        result: { kind: 'teams', winners: ['a'], losers: ['b'] },
      };
    },
    timers: (state) => state.timers,
    out: (state) => state.out,
    view: (state, viewer) => ({ step: state.step, viewer }),
    result: (state) => state.result,
  };
  return { ...(toy as unknown as GameDefinition), ...overrides };
}

const players = [
  { seat: 'a', name: 'Ann', character: 'knight' },
  { seat: 'b', name: 'Bo', character: 'mage' },
];

const toy = makeToy();
let session: Session;

beforeEach(() => {
  session = start({ game: toy, config: {}, players, seed: 7, now: 0 });
});

function send(input: Input, now: number, game = toy) {
  const outcome = dispatch(game, session, input, now);
  session = outcome.session;
  return outcome.rejected;
}

const state = () => session.state as ToyState;
const tap = (seat = 'a', step = 'one', data: unknown = { value: 3 }): Input => ({
  type: 'move',
  seat,
  step,
  move: 'tap',
  data,
});

describe('starting', () => {
  test('refuses too few or too many players', () => {
    const begin = (count: number) => () =>
      start({
        game: toy,
        config: {},
        players: Array.from({ length: count }, (_, i) => ({
          seat: `s${i}`,
          name: 'N',
          character: 'monk',
        })),
        seed: 1,
        now: 0,
      });
    expect(begin(1)).toThrow(/2.*4 players/);
    expect(begin(5)).toThrow(/2.*4 players/);
  });

  test('refuses two players in one seat', () => {
    const twins = [players[0]!, players[0]!];
    expect(() => start({ game: toy, config: {}, players: twins, seed: 1, now: 0 })).toThrow(/seat/);
  });

  test('refuses a config the schema rejects', () => {
    const game = makeToy({ config: z.object({ rounds: z.number() }) });
    expect(() => start({ game, config: {}, players, seed: 1, now: 0 })).toThrow();
  });
});

describe('moves', () => {
  test('reach the game as an event', () => {
    expect(send(tap(), 100)).toBeNull();
    expect(state().log).toEqual(['move:a=3@100']);
  });

  test.each([
    ['wrong-step', tap('a', 'two')],
    ['unknown-seat', tap('nobody')],
    ['unknown-move', { ...tap(), move: 'cheat' }],
    ['unknown-move', { ...tap(), move: 'toString' }],
    ['invalid-move', tap('a', 'one', { value: 'x' })],
  ] as [string, Input][])('are refused as %s', (reason, input) => {
    expect(send(input, 100)).toBe(reason);
    expect(state().log).toEqual([]);
  });

  test('are refused after the deadline, even if no tick came first', () => {
    expect(send(tap(), 1000)).toBe('wrong-step');
    expect(state().log).toEqual(['timer:one@1000']);
  });

  test('are refused from a player who is out', () => {
    send({ type: 'tick' }, 1000);
    expect(send(tap('b', 'two'), 1100)).toBe('out');
    expect(send(tap('a', 'two'), 1100)).toBeNull();
  });
});

describe('timers', () => {
  test('fire in order, each at its own deadline', () => {
    send({ type: 'tick' }, 999);
    expect(state().log).toEqual([]);
    send({ type: 'tick' }, 5000);
    expect(state().log).toEqual(['timer:one@1000', 'timer:two@1500']);
    expect(session.result).toEqual({ kind: 'teams', winners: ['a'], losers: ['b'] });
    expect(session.timers).toEqual([]);
  });

  test('keep their remaining time while they stay declared', () => {
    send(tap(), 400);
    expect(session.timers).toEqual([{ id: 'one', remainingMs: 600, adjustable: true }]);
  });

  test('do not run while paused', () => {
    send({ type: 'pause' }, 400);
    send({ type: 'tick' }, 90_000);
    expect(state().log).toEqual([]);
    expect(send(tap(), 90_000)).toBe('paused');
    send({ type: 'resume' }, 90_000);
    send({ type: 'tick' }, 90_599);
    expect(state().log).toEqual([]);
    send({ type: 'tick' }, 90_600);
    expect(state().log).toEqual(['timer:one@90600']);
  });

  test('can be extended or skipped only when adjustable', () => {
    send({ type: 'extendTimer', step: state().step, id: 'one', ms: 1000 }, 500);
    send({ type: 'tick' }, 1999);
    expect(state().log).toEqual([]);
    expect(send({ type: 'skipTimer', step: state().step, id: 'one' }, 1999)).toBeNull();
    expect(state().log).toEqual(['timer:one@1999']);
    expect(send({ type: 'skipTimer', step: state().step, id: 'two' }, 2000)).toBe('not-adjustable');
    expect(send({ type: 'skipTimer', step: state().step, id: 'one' }, 2000)).toBe('unknown-timer');
    expect(send({ type: 'extendTimer', step: state().step, id: 'two', ms: 1000 }, 2000)).toBe(
      'not-adjustable',
    );
  });

  test.each([NaN, Infinity, 0, -400])('cannot be extended by %s', (ms) => {
    expect(send({ type: 'extendTimer', step: state().step, id: 'one', ms }, 500)).toBe(
      'invalid-time',
    );
    expect(session.timers[0]?.remainingMs).toBe(500);
  });

  test('are not skipped or extended by a tap made in an earlier step', () => {
    send({ type: 'tick' }, 1000);
    for (const type of ['skipTimer', 'extendTimer'] as const) {
      expect(send({ type, step: 'one', id: 'two', ms: 1 }, 1000)).toBe('wrong-step');
    }
  });

  test('survive a clock that jumps backwards', () => {
    send({ type: 'tick' }, 400);
    send({ type: 'tick' }, 100);
    expect(session.timers[0]?.remainingMs).toBe(600);
    send({ type: 'tick' }, 700);
    expect(state().log).toEqual(['timer:one@700']);
  });
});

describe('people coming and going', () => {
  test('away and back reach the game, even while paused', () => {
    send({ type: 'pause' }, 0);
    send({ type: 'playerAway', seat: 'a' }, 10);
    send({ type: 'playerBack', seat: 'a' }, 20);
    expect(state().log).toEqual(['playerAway:a@10', 'playerBack:a@20']);
  });

  test('a removed player can no longer act or see a private view', () => {
    expect(send({ type: 'removePlayer', seat: 'b' }, 10)).toBeNull();
    expect(state().log).toEqual(['command:removePlayer@10']);
    expect(send(tap('b'), 20)).toBe('unknown-seat');
    expect(send({ type: 'removePlayer', seat: 'b' }, 20)).toBe('unknown-seat');
    expect(frameFor(toy, session, 'b').view).toMatchObject({ viewer: { kind: 'public' } });
  });

  test('a late joiner is added only if the game allows it and has room', () => {
    const join = (seat: string): Input => ({
      type: 'addPlayer',
      player: { seat, name: seat, character: 'elf' },
    });
    const watchOnly = makeToy({ manifest: { ...toy.manifest, lateJoin: 'watch' } });
    expect(send(join('c'), 10, watchOnly)).toBe('not-allowed');
    expect(send(join('a'), 10)).toBe('seat-taken');
    expect(send(join('c'), 10)).toBeNull();
    expect(send(tap('c'), 20)).toBeNull();
    expect(send(join('d'), 30)).toBeNull();
    expect(send(join('e'), 40)).toBe('not-allowed');
  });
});

describe('after the game', () => {
  test('nothing more is accepted', () => {
    send({ type: 'tick' }, 5000);
    expect(send(tap('a', 'over'), 5001)).toBe('finished');
    expect(send({ type: 'removePlayer', seat: 'a' }, 5001)).toBe('finished');
  });
});

describe('views', () => {
  test('each viewer is told apart', () => {
    const viewer = (seat: string | null) =>
      (frameFor(toy, session, seat).view as { viewer: unknown }).viewer;
    expect(viewer(null)).toEqual({ kind: 'public' });
    expect(viewer('b')).toEqual({ kind: 'player', seat: 'b' });
    expect(viewer('stranger')).toEqual({ kind: 'public' });
    send({ type: 'tick' }, 1000);
    expect(viewer('b')).toEqual({ kind: 'out', seat: 'b' });
  });

  test('a frame carries the step and timers but not the state', () => {
    expect(frameFor(toy, session, null)).toEqual({
      viewer: { kind: 'public' },
      step: 'one',
      paused: false,
      timers: [{ id: 'one', remainingMs: 1000, adjustable: true }],
      view: { step: 'one', viewer: { kind: 'public' } },
      result: null,
    });
  });
});

describe('snapshots', () => {
  const saved = () => JSON.parse(JSON.stringify(session)) as unknown;

  test('come back paused, with the time that was left', () => {
    send(tap(), 400);
    session = restore(toy, saved(), 1_000_000);
    expect(session.paused).toBe(true);
    send({ type: 'resume' }, 2_000_000);
    send({ type: 'tick' }, 2_000_599);
    expect(state().log).toHaveLength(1);
    send({ type: 'tick' }, 2_000_600);
    expect(state().log).toHaveLength(2);
  });

  test('continue the same dice', () => {
    const uninterrupted = dispatch(toy, session, tap(), 100).session.state as ToyState;
    session = restore(toy, saved(), 100);
    send({ type: 'resume' }, 100);
    send(tap(), 100);
    expect(state().roll).toBe(uninterrupted.roll);
  });

  test('of a finished game are not paused, since nothing could resume them', () => {
    send({ type: 'tick' }, 5000);
    expect(restore(toy, saved(), 5000)).toEqual(session);
  });

  test('are refused by another game or version', () => {
    const newer = makeToy({ manifest: { ...toy.manifest, version: '1.0.1' } });
    expect(() => restore(newer, saved(), 0)).toThrow(/1\.0\.0/);
  });
});

describe('mistakes in a game are caught', () => {
  const begin = (overrides: Partial<GameDefinition>) => () =>
    start({ game: makeToy(overrides), config: {}, players, seed: 1, now: 0 });

  test.each([
    ['a date', new Date(0)],
    ['a map', new Map()],
    ['a function', () => 1],
    ['undefined', undefined],
    ['NaN', NaN],
  ])('state holding %s', (_name, value) => {
    expect(begin({ setup: () => ({ step: 'x', deep: [{ value }] }) })).toThrow(
      /state\.deep\[0\]\.value/,
    );
  });

  test('state without a step', () => {
    expect(begin({ setup: () => ({}) as never })).toThrow(/step/);
  });

  test('changing the old state instead of returning a new one', () => {
    const game = makeToy({
      reduce(state) {
        (state as ToyState).log.push('oops');
        return state;
      },
    });
    session = start({ game, config: {}, players, seed: 1, now: 0 });
    expect(() => send(tap(), 1, game)).toThrow(TypeError);
  });

  test.each([
    ['a zero duration', [{ id: 'x', durationMs: 0 }]],
    [
      'a repeated id',
      [
        { id: 'x', durationMs: 1 },
        { id: 'x', durationMs: 2 },
      ],
    ],
  ])('timers with %s', (_name, timers) => {
    expect(begin({ timers: () => timers })).toThrow(/timer/i);
  });

  test.each<[string, Result]>([
    ['an unknown seat', { kind: 'teams', winners: ['a', 'zz'], losers: ['b'] }],
    ['a missing player', { kind: 'teams', winners: ['a'], losers: [] }],
    ['a player listed twice', { kind: 'teams', winners: ['a', 'b'], losers: ['b'] }],
    ['too large a bonus', { kind: 'teams', winners: ['a'], losers: ['b'], bonus: { a: 3 } }],
    [
      'a bonus for an unknown seat',
      { kind: 'teams', winners: ['a'], losers: ['b'], bonus: { z: 1 } },
    ],
    [
      'a rank below 1',
      {
        kind: 'ranked',
        ranks: [
          { seat: 'a', rank: 0 },
          { seat: 'b', rank: 1 },
        ],
      },
    ],
  ])('a result with %s', (_name, result) => {
    expect(begin({ result: () => result })).toThrow();
  });
});

test('a game can refuse settings that do not suit the number of players', () => {
  const game = makeToy({
    setupProblem: (_config, players) => (players === 3 ? 'Three is a crowd.' : null),
  });
  const begin = (count: number) => () =>
    start({
      game,
      config: {},
      players: ['a', 'b', 'c']
        .slice(0, count)
        .map((seat) => ({ seat, name: seat, character: 'x' })),
      seed: 1,
      now: 0,
    });
  expect(begin(2)).not.toThrow();
  expect(begin(3)).toThrow('Three is a crowd.');
});

test('what a game remembers reaches the next one, and a game need not remember', () => {
  const seen: unknown[] = [];
  const plain = makeToy();
  const forgetful = start({ game: plain, config: {}, players: PAIR, seed: 1, now: 0 });
  expect(memoryOf(plain, forgetful)).toBeUndefined();

  const game = makeToy({
    setup(ctx, config, players, memory) {
      seen.push(memory);
      return plain.setup(ctx, config, players) as ToyState;
    },
    remember: ({ step }: ToyState) => ({ last: step }),
  });
  const first = start({ game, config: {}, players: PAIR, seed: 1, now: 0 });
  const memory = memoryOf(game, first);
  expect(memory).toEqual({ last: 'one' });
  start({ game, config: {}, players: PAIR, seed: 1, now: 0, memory });
  expect(seen).toEqual([undefined, { last: 'one' }]);
  expect(() => memoryOf(makeToy({ remember: () => new Date() }), first)).toThrow('memory');
});

const PAIR = ['a', 'b'].map((seat) => ({ seat, name: seat, character: 'knight' }));
