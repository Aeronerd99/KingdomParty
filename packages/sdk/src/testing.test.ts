import { describe, expect, test } from 'vitest';
import { defineGame, z, type GameEvent } from './index.ts';
import { checkGame, type Bot } from './testing.ts';

// Each game here has one deliberate mistake, to prove checkGame notices it.

interface State {
  step: string;
  picks: Record<string, number>;
  seats: string[];
  extra: number;
}
const moves = { pick: z.number().int() };

type Reduce = (state: State, event: GameEvent<typeof moves>) => State;
const goodReduce: Reduce = (state, event) => {
  if (event.type === 'timer') return { ...state, step: 'over' };
  if (event.type !== 'move') return state;
  return { ...state, picks: { ...state.picks, [event.seat]: event.data } };
};

function makeGame({
  reduce = goodReduce,
  leak = false,
  timer = true,
}: { reduce?: Reduce; leak?: boolean; timer?: boolean } = {}) {
  return defineGame({
    manifest: {
      id: 'toy',
      version: '1.0.0',
      sdk: '^0.1.0',
      players: { min: 2, max: 8 },
      display: 'none',
      theme: 'tavern',
      summary: 'A toy.',
      minutes: 1,
    },
    config: z.object({}),
    moves,
    setup: (_ctx, _config, players): State => ({
      step: 'pick',
      picks: {},
      seats: players.map((player) => player.seat),
      extra: 0,
    }),
    reduce,
    timers: (state) => (timer && state.step === 'pick' ? [{ id: 'pick', durationMs: 1000 }] : []),
    view: (state, viewer) => ({
      mine: viewer.kind === 'player' ? (state.picks[viewer.seat] ?? null) : null,
      all: leak ? state.picks : null,
    }),
    result: (state) =>
      state.step === 'over'
        ? { kind: 'ranked', ranks: state.seats.map((seat) => ({ seat, rank: 1 })) }
        : null,
  });
}

type ToyGame = ReturnType<typeof makeGame>;
const bot: Bot<ToyGame> = ({ view, random }) =>
  view.mine === null ? { move: 'pick', data: random.int(1, 100) } : null;
const check = (game: ToyGame) => checkGame({ game, bot, games: 20, players: { min: 2, max: 4 } });

describe('checkGame', () => {
  test('passes a correct game', () => {
    expect(check(makeGame()).finished).toBe(20);
  });

  test('catches a secret in the wrong view', () => {
    expect(() => check(makeGame({ leak: true }))).toThrow(/leak/i);
  });

  test('accepts sharing that the game declares', () => {
    const game = makeGame({ leak: true });
    const report = checkGame({ game, bot, games: 5, mayShare: () => true, hasSecrets: false });
    expect(report.finished).toBe(5);
  });

  test('catches outside randomness', () => {
    const reduce: Reduce = (state, event) => ({
      ...goodReduce(state, event),
      extra: Math.random(),
    });
    expect(() => check(makeGame({ reduce }))).toThrow(/replay/i);
  });

  test('catches memory kept outside the state', () => {
    let calls = 0;
    const reduce: Reduce = (state, event) => ({ ...goodReduce(state, event), extra: ++calls });
    expect(() => check(makeGame({ reduce }))).toThrow(/replay/i);
  });

  test('catches a game that gets stuck', () => {
    expect(() => check(makeGame({ timer: false }))).toThrow(/stuck/i);
  });

  test('catches a game that waits forever for a sleeping phone', () => {
    const reduce: Reduce = (state, event) => {
      const next = goodReduce(state, event);
      return next.seats.every((seat) => seat in next.picks) ? { ...next, step: 'over' } : next;
    };
    expect(() => check(makeGame({ reduce, timer: false }))).toThrow(/stuck/i);
    expect(check(makeGame({ reduce })).finished).toBe(20);
  });

  test('catches a secret from setup kept outside the state', () => {
    let secret = 0;
    const game = makeGame({
      reduce: (state, event) => ({ ...goodReduce(state, event), extra: secret }),
    });
    const { setup } = game;
    game.setup = (ctx, config, players) => {
      secret = ctx.random.int(1, 1000);
      return setup(ctx, config, players);
    };
    expect(() => check(game)).toThrow(/reloading/i);
  });

  test('catches a view that is not the same each time', () => {
    const game = makeGame();
    const { view } = game;
    game.view = (state, viewer) => ({ ...view(state, viewer), noise: Math.random() });
    expect(() =>
      checkGame({ game, bot, games: 5, hasSecrets: false, mayShare: () => true }),
    ).toThrow(/reloading/i);
  });

  test('catches a bot that never varies, because it would hide leaks', () => {
    const dull: Bot<ToyGame> = ({ view }) =>
      view.mine === null ? { move: 'pick', data: 1 } : null;
    const options = { game: makeGame({ leak: true }), bot: dull, games: 5 };
    expect(() => checkGame(options)).toThrow(/vary/i);
    expect(checkGame({ ...options, hasSecrets: false }).finished).toBe(5);
  });

  test('catches a late joiner the game forgot', () => {
    const game = makeGame();
    game.manifest = { ...game.manifest, lateJoin: 'allow' };
    expect(() => checkGame({ game, bot, games: 200 })).toThrow(/leaves out a player/);
  });
});

test('checkGame compares choices that differ only in the kind of move', () => {
  const make = (leak: boolean) =>
    defineGame({
      manifest: {
        id: 'potions',
        version: '1.0.0',
        sdk: '^0.1.0',
        players: { min: 2, max: 4 },
        display: 'none',
        theme: 'tavern',
        summary: 'Heal or poison.',
        minutes: 1,
      },
      config: z.object({}),
      moves: { heal: z.null(), poison: z.null() },
      setup: (_ctx, _config, players): PotionState => ({
        step: 'night',
        used: {},
        seats: players.map((player) => player.seat),
      }),
      reduce(state, event): PotionState {
        if (event.type === 'timer') return { ...state, step: 'over' };
        if (event.type !== 'move') return state;
        return { ...state, used: { ...state.used, [event.seat]: event.move } };
      },
      timers: () => [{ id: 'night', durationMs: 1000 }],
      view: (state, viewer) => ({
        done: viewer.kind === 'player' && viewer.seat in state.used,
        used: leak ? state.used : null,
      }),
      result: (state) =>
        state.step === 'over' ? { kind: 'teams', winners: state.seats, losers: [] } : null,
    });
  const play = (leak: boolean) =>
    checkGame({
      game: make(leak),
      games: 20,
      bot: ({ view, random }) =>
        view.done ? null : { move: random.pick(['heal', 'poison'] as const), data: null },
    });
  expect(() => play(true)).toThrow(/leak/i);
  expect(play(false).secretsChecked).toBeGreaterThan(0);
});

interface PotionState {
  step: string;
  used: Record<string, string>;
  seats: string[];
}

test('checkGame does not call an open win a leak', () => {
  // The first player to roll a six wins at once, without a new step.
  const game = defineGame({
    ...makeGame(),
    reduce: goodReduce,
    result: (state: State) =>
      Object.values(state.picks).includes(6) || state.step === 'over'
        ? { kind: 'teams' as const, winners: state.seats, losers: [] }
        : null,
  });
  const roller: Bot<typeof game> = ({ view, random }) =>
    view.mine === null ? { move: 'pick', data: random.int(1, 6) } : null;
  expect(checkGame({ game, bot: roller, games: 300 }).finished).toBe(300);
});
