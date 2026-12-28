import { startTestGame } from '@kingdom-party/sdk/testing';
import { describe, expect, test } from 'vitest';
import { FACTS } from './facts.ts';
import game, { layBanners, winningBanner } from './index.ts';
import { TABLE } from './table.ts';

const open = (players = 4, config = {}, seed = 1, memory?: unknown) =>
  startTestGame({ game, players, config, seed, memory });
type Table = ReturnType<typeof open>;

const seatsOf = (table: Table) => table.state.seats;
function count(table: Table, numbers: number[]) {
  numbers.forEach((number, i) => table.move(seatsOf(table)[i]!, 'number', number));
}
function guess(table: Table, guesses: number[]) {
  guesses.forEach((each, i) => table.move(seatsOf(table)[i]!, 'guess', each));
}
/** Places the gold of each player in turn: pairs of a banner and an amount. */
const bet = (table: Table, bets: [banner: number, gold: number][][]) =>
  bets.forEach((each, i) => place(table, seatsOf(table)[i]!, each));
const place = (
  table: Table,
  seat: string,
  on: [banner: number, gold: number][],
  stake: Stake = null,
) => table.move(seat, 'bet', { on: on.map(([banner, gold]) => ({ banner, gold })), stake });
type Stake = { banner: number; gold: number } | null;
/** To the next question, whatever is going on. */
function skipQuestion(table: Table) {
  const { question } = table.state;
  while (table.state.question === question && table.state.phase !== 'over') {
    table.advance(table.session.timers[0]!.remainingMs);
  }
}

describe('banners', () => {
  const odds = (guesses: number[]) =>
    layBanners(Object.fromEntries(guesses.map((each, i) => [`p${i}`, each]))).map((banner) => [
      banner.guess,
      banner.odds,
    ]);

  test('the middle pays least, and each step outward 1 more', () => {
    expect(odds([30, 10, 20])).toEqual([
      [null, 6],
      [10, 3],
      [20, 2],
      [30, 3],
    ]);
  });
  test('with no middle, the two nearest pay 3 times', () => {
    expect(odds([1, 2, 3, 4]).map(([, each]) => each)).toEqual([6, 4, 3, 3, 4]);
    expect(odds([1, 2, 3, 4, 5, 6, 7, 8]).map(([, each]) => each)).toEqual([
      6, 6, 5, 4, 3, 3, 4, 5, 6,
    ]);
  });
  test('equal guesses share a banner', () => {
    expect(layBanners({ a: 5, b: 5, c: 9 })[1]).toEqual({ guess: 5, odds: 3, seats: ['a', 'b'] });
  });
  test('nothing can be lower than a guess of zero', () => {
    expect(odds([0, 4])).toEqual([
      [0, 3],
      [4, 3],
    ]);
  });
  test('the closest without going over wins', () => {
    const banners = layBanners({ a: 10, b: 20, c: 30 });
    expect([9, 10, 19, 20, 29, 30, 999].map((answer) => winningBanner(banners, answer))).toEqual([
      0, 1, 1, 2, 2, 3, 3,
    ]);
    expect(winningBanner([], 5)).toBeNull();
  });
});

describe('questions about the table', () => {
  test('the first is one, and they take turns with facts', () => {
    const table = open();
    const kinds: string[] = [];
    while (table.state.phase !== 'over') {
      kinds.push(table.state.phase === 'count' ? 'table' : 'fact');
      if (table.state.phase === 'count') count(table, [1, 2, 3, 4]);
      skipQuestion(table);
    }
    expect(kinds).toEqual(['table', 'fact', 'table', 'fact', 'table', 'fact', 'table']);
  });

  test('the answer is the total, and nobody ever sees a number that is not theirs', () => {
    const [one, two] = [open(), open()];
    count(one, [1, 2, 3, 4]);
    count(two, [1, 3, 2, 4]);
    expect(one.state.answer).toBe(10);
    for (const phase of ['guess', 'bet', 'reveal']) {
      expect(one.state.phase).toBe(phase);
      for (const seat of [null, 'p1', 'p4']) expect(one.frame(seat)).toEqual(two.frame(seat));
      for (const table of [one, two]) {
        if (phase === 'guess') guess(table, [5, 6, 7, 8]);
        if (phase === 'bet') bet(table, Array(4).fill([[1, 1]]));
      }
    }
  });

  test('the total waits until betting is over', () => {
    const table = open();
    count(table, [4, 3, 2, 1]);
    const seen = () => JSON.stringify([null, 'p1', 'p2'].map((seat) => table.view(seat)));
    expect(seen()).not.toContain('"answer":');
    guess(table, [5, 6, 7, 8]);
    expect(seen()).not.toContain('"answer":');
    bet(table, Array(4).fill([[1, 1]]));
    expect(table.view(null)).toMatchObject({ phase: 'reveal', answer: 10 });
  });

  test('a number above the limit is ignored', () => {
    const table = open();
    const { most } = table.view('p1') as { most: number };
    table.move('p1', 'number', most + 1);
    expect(table.view('p1')).toMatchObject({ yours: null, done: 0 });
  });

  test('with only two answers, which would give both away, a fact is asked instead', () => {
    const table = open();
    count(table, [1, 2]);
    table.advance(40_000);
    expect(table.state).toMatchObject({ phase: 'guess', kind: 'fact', question: 1 });
    const other = open();
    count(other, [1, 2, 3]);
    other.advance(40_000);
    expect(other.state).toMatchObject({ phase: 'guess', kind: 'table', answer: 6 });
    expect(other.view(null)).toMatchObject({ counted: 3 });
  });

  test('the number of somebody who leaves later still counts', () => {
    const table = open(5);
    count(table, [1, 2, 3, 4, 5]);
    table.send({ type: 'removePlayer', seat: 'p5' });
    expect(table.state.answer).toBe(15);
  });
});

describe('gold', () => {
  /** Answer 10; guesses 5, 10, 15 and 20, so the second guess wins and pays 3. */
  function betting(players = 4, config = {}) {
    const table = open(players, config);
    count(table, [4, 3, 3, ...Array<number>(players - 3).fill(0)]);
    guess(table, [5, 10, 15, 20, 20, 20, 20, 20].slice(0, players));
    return table;
  }

  test('everyone starts with 20 and pays an ante of 2 into the pot', () => {
    const table = betting();
    expect(table.state.gold).toEqual({ p1: 18, p2: 18, p3: 18, p4: 18 });
    for (const seat of [null, 'p1']) expect(table.view(seat)).toMatchObject({ pot: 8 });
  });

  test('a right bet comes back with its odds, a wrong one is lost, and the best guess gets the pot', () => {
    const table = betting();
    bet(table, [
      [[2, 10]],
      [
        [2, 3],
        [1, 4],
      ],
      [[3, 7]],
      [],
    ]);
    expect(table.state.gains['p2']).toEqual({ bets: 5, pot: 8, forged: 0, staked: 0 });
    expect(table.state.gold).toEqual({ p1: 48, p2: 31, p3: 11, p4: 18 });
    expect(table.state.pot).toBe(0);
  });

  test('any amount up to 10 in all, and never more than you have', () => {
    const table = betting();
    const refused = () => expect(table.view('p1')).toMatchObject({ done: 0, yours: null });
    place(table, 'p1', [[1, 11]]);
    refused();
    place(table, 'p1', [
      [1, 6],
      [2, 5],
    ]);
    refused();
    place(table, 'p1', [[9, 1]]);
    refused();
    place(table, 'p1', [[1, 1]], { banner: 1, gold: 1 });
    refused();
    place(table, 'p1', [
      [1, 7],
      [2, 3],
    ]);
    expect(table.view('p1')).toMatchObject({ done: 1 });
  });

  test('bets may change until all are in, and a forgotten bet costs nothing', () => {
    const table = betting();
    place(table, 'p1', [[2, 10]]);
    place(table, 'p1', [[1, 4]]);
    table.advance(60_000);
    expect(table.state.gold).toEqual({ p1: 14, p2: 26, p3: 18, p4: 18 });
  });

  test('those who wrote the same winning guess share the pot, and the rest of it stays', () => {
    const table = open(5);
    count(table, [4, 3, 3, 0, 0]);
    guess(table, [9, 9, 9, 20, 30]);
    bet(table, [[], [], [], [], []]);
    expect(table.state.gains['p1']).toMatchObject({ pot: 3 });
    expect(table.state.pot).toBe(1);
    skipQuestion(table);
    expect(table.state.pot).toBe(11);
  });

  test('everyone too high: “lower than all of these” pays 6 for each, and the pot stays', () => {
    const table = open();
    count(table, [1, 1, 1, 1]);
    guess(table, [5, 6, 7, 8]);
    bet(table, [[[0, 5]], [[1, 5]], [], []]);
    expect(table.state.gold).toEqual({ p1: 48, p2: 13, p3: 18, p4: 18 });
    skipQuestion(table);
    expect(table.view(null)).toMatchObject({ pot: 16 });
  });

  test('nobody is ever out: the king makes up 5 gold before the ante', () => {
    const table = betting();
    // 18, less 10, less the next ante.
    bet(table, [[[4, 10]], [], [], []]);
    skipQuestion(table);
    expect(table.state.gold['p1']).toBe(6);
    const { answer } = table.state;
    guess(table, [answer, answer + 1, answer + 2, answer + 3]);
    place(table, 'p1', [[4, 6]]);
    table.advance(60_000);
    // All six are gone, but the pot was won. Without that:
    const { p1: gold } = table.state.gold;
    expect(gold).toBe(table.state.gains['p1']!.pot);

    const poor = betting();
    bet(poor, [[[4, 10]], [], [], []]);
    skipQuestion(poor);
    guess(poor, [0, poor.state.answer, 0, 0]);
    place(poor, 'p1', [[0, 6]]);
    poor.advance(60_000);
    expect(poor.state.gold['p1']).toBe(0);
    skipQuestion(poor);
    expect(poor.state.gold['p1']).toBe(3);
  });

  test('if nobody guesses there is nothing to bet on', () => {
    const table = open();
    count(table, [1, 1, 1, 1]);
    table.advance(45_000);
    expect(table.view(null)).toMatchObject({ phase: 'reveal', banners: [], winner: null });
  });
});

describe('double or nothing', () => {
  /** The last question of three, with nothing bet before it. */
  function last(config = {}) {
    const table = open(4, { questions: 3, ...config });
    while (table.state.question < 3) skipQuestion(table);
    count(table, [4, 3, 3, 0]);
    guess(table, [5, 10, 15, 20]);
    return table;
  }

  test('a stake doubles if right, is lost if wrong, and cannot exceed what is left', () => {
    const table = last();
    // Three antes. Nobody guessed before, so the pot holds all twelve of them.
    expect(table.view('p1')).toMatchObject({ mayStake: true, gold: 14, pot: 24 });
    place(table, 'p1', [[2, 4]], { banner: 2, gold: 11 });
    expect(table.view('p1')).toMatchObject({ yours: null });
    place(table, 'p1', [[2, 4]], { banner: 2, gold: 10 });
    place(table, 'p2', [], { banner: 1, gold: 14 });
    place(table, 'p3', [], { banner: 1, gold: 4 });
    place(table, 'p4', []);
    expect(table.state.gold).toEqual({ p1: 36, p2: 24, p3: 10, p4: 14 });
    table.runTimers();
    expect(table.session.result).toEqual({
      kind: 'ranked',
      ranks: [
        { seat: 'p1', rank: 1 },
        { seat: 'p2', rank: 2 },
        { seat: 'p3', rank: 4 },
        { seat: 'p4', rank: 3 },
      ],
    });
  });

  test('it can be turned off', () => {
    const table = last({ doubleOrNothing: false });
    expect(table.view('p1')).toMatchObject({ mayStake: false });
    place(table, 'p1', [], { banner: 2, gold: 1 });
    expect(table.view('p1')).toMatchObject({ yours: null });
  });
});

describe('the Forger', () => {
  const forging = (seed = 1) => {
    const table = open(5, { forger: true }, seed);
    count(table, [4, 3, 3, 0, 0]);
    return table;
  };

  test('there is none unless chosen, and it takes 5 players', () => {
    expect(game.config.parse({})).toMatchObject({ forger: false, doubleOrNothing: true });
    const table = open(5);
    count(table, [1, 1, 1, 1, 1]);
    expect(table.state.forger).toBeNull();
    expect(table.view('p1')).toMatchObject({ note: null });
    expect(() => open(4, { forger: true })).toThrow('5 players');
  });

  test('only the Forger sees a range, which holds the answer', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const table = forging(seed);
      const { forger, range } = table.state;
      expect(range!.low).toBeLessThanOrEqual(10);
      expect(range!.high).toBeGreaterThanOrEqual(10);
      expect(range!.low).toBeGreaterThanOrEqual(0);
      for (const seat of table.state.seats) {
        expect((table.view(seat) as { note: unknown }).note).toEqual(
          seat === forger ? { forger: true, ...range } : { forger: false },
        );
      }
      expect(table.view(null)).toMatchObject({ note: null });
    }
  });

  test('nobody can tell who it is until the reveal', () => {
    const table = forging();
    const { state } = table;
    const [other] = state.seats.filter((seat) => seat !== state.forger);
    const changed = { ...state, forger: other!, range: { low: 0, high: 99 } };
    for (const seat of state.seats.filter((each) => each !== other && each !== state.forger)) {
      const viewer = { kind: 'player', seat } as const;
      expect(game.view(changed, viewer)).toEqual(game.view(state, viewer));
    }
    expect(game.view(changed, { kind: 'public' })).toEqual(game.view(state, { kind: 'public' }));
  });

  test('it earns 5 if most of the gold of the others is on wrong banners', () => {
    for (const [wrong, earned] of [
      [6, 5],
      [5, 0],
    ] as const) {
      const table = forging();
      const { forger, seats } = table.state;
      guess(table, [10, 20, 30, 40, 50]);
      for (const seat of seats) {
        // What the Forger bets does not count.
        if (seat === forger) place(table, seat, [[2, 10]]);
        else
          place(table, seat, [
            [2, wrong],
            [1, 10 - wrong],
          ]);
      }
      expect(table.state.gains[forger!]!.forged).toBe(earned);
      expect(table.view(null)).toMatchObject({ phase: 'reveal', forger });
    }
  });

  test('everyone has a turn before anyone has another', () => {
    const table = open(5, { forger: true, questions: 5 });
    const forgers = new Set<string>();
    while (table.state.phase !== 'over') {
      if (table.state.phase === 'count') count(table, [1, 1, 1, 1, 1]);
      forgers.add(table.state.forger!);
      skipQuestion(table);
    }
    expect(forgers.size).toBe(5);
  });

  test('a Forger who leaves earns nothing and spoils nothing', () => {
    const table = forging();
    guess(table, [10, 20, 30, 40, 50]);
    table.send({ type: 'removePlayer', seat: table.state.forger! });
    expect(table.state.forger).toBeNull();
    for (const seat of table.state.seats) place(table, seat, [[2, 1]]);
    expect(table.state.phase).toBe('reveal');
  });
});

describe('leaving', () => {
  test('nobody waits for a player who left', () => {
    const table = open(5);
    count(table, [1, 1, 1, 1]);
    table.send({ type: 'removePlayer', seat: 'p5' });
    expect(table.state.phase).toBe('guess');
    guess(table, [1, 2, 3]);
    table.send({ type: 'removePlayer', seat: 'p4' });
    expect(table.state.phase).toBe('bet');
  });

  test('a banner stays when whoever wrote it leaves, so that bets keep their meaning', () => {
    const table = open(5);
    count(table, [4, 3, 3, 0, 0]);
    guess(table, [5, 10, 15, 20, 25]);
    place(table, 'p1', [[2, 10]]);
    table.send({ type: 'removePlayer', seat: 'p2' });
    expect(table.view(null)).toMatchObject({ phase: 'bet' });
    table.advance(60_000);
    expect(table.view(null)).toMatchObject({ winner: 2 });
    expect(table.state.gold['p1']).toBe(18 + 30);
  });

  test('below three players the game ends', () => {
    const table = open(4);
    table.send({ type: 'removePlayer', seat: 'p1' });
    table.send({ type: 'removePlayer', seat: 'p2' });
    expect(table.session.result).toMatchObject({ kind: 'ranked' });
  });
});

describe('no repeats', () => {
  const asked = ({ state: { kind, item } }: Table) => `${kind}-${item}`;

  /** Plays games one after another, each given what the last remembered. */
  function play(games: number, memory?: unknown) {
    const all: string[] = [];
    for (let i = 0; i < games; i++) {
      const table = open(4, { questions: 9 }, i + 1, memory);
      while (table.state.phase !== 'over') {
        if (table.state.phase === 'count') count(table, [1, 1, 1, 1]);
        all.push(asked(table));
        skipQuestion(table);
      }
      memory = JSON.parse(JSON.stringify(table.memory));
    }
    return { all, memory };
  }

  test('nothing returns until its whole list was used, and then the oldest does', () => {
    for (const [kind, size, perGame] of [
      ['table', TABLE.length, 5],
      ['fact', FACTS.length, 4],
    ] as const) {
      const { all } = play(Math.ceil((size + 20) / perGame));
      const ids = all.filter((id) => id.startsWith(kind));
      expect(new Set(ids.slice(0, size)).size).toBe(size);
      expect(ids.slice(size, size + 20)).toEqual(ids.slice(0, 20));
    }
  });

  test('a question counts once it is asked, even if the game is abandoned', () => {
    const table = open();
    expect(table.memory).toEqual({ table: [table.state.item], fact: [] });
  });

  test('a memory that makes no sense is ignored', () => {
    for (const memory of [
      'junk',
      null,
      { table: 'x' },
      { table: [-1, 1e9, 2.5, 3, 3], fact: [] },
    ]) {
      expect(open(4, {}, 1, memory).state.phase).toBe('count');
    }
    expect(open(4, {}, 1, { table: [1e9, 3, 3], fact: [] }).memory).toMatchObject({
      table: [3, expect.any(Number)],
    });
  });
});
