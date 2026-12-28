import { startTestGame } from '@kingdom-party/sdk/testing';
import { describe, expect, test } from 'vitest';
import { POINTS } from './constants.ts';
import game from './index.ts';
import { PLACES, twinOf, WANDERERS } from './places.ts';

const begin = (players = 5, config: object = {}, seed = 1) =>
  startTestGame({ game, players, config, seed });
type Table = ReturnType<typeof begin>;
type Kind = Table['state']['kind'];

const see = <Phase extends string>(table: Table, seat: string | null, phase: Phase) => {
  const view = table.view(seat);
  expect(view.phase).toBe(phase);
  return view as Extract<typeof view, { phase: Phase }>;
};
const next = (table: Table) =>
  table.advance(Math.min(...table.session.timers.map(({ remainingMs }) => remainingMs)));
function skipTo(table: Table, phase: string): void {
  for (let i = 0; table.view(null).phase !== phase; i++) {
    if (i > 60) throw new Error(`Never reached ${phase}`);
    next(table);
  }
}
const having = (table: Table, part: string) =>
  table.state.seats.filter((seat) => table.state.guests[seat]!.part === part);
const others = (table: Table, seat: string) => table.state.seats.filter((each) => each !== seat);

/** A game at the start of its second round, which has this kind of guest list. */
function secondRound(kind: Kind, players = 5, config: object = {}): Table {
  for (let seed = 1; seed < 200; seed++) {
    const table = begin(players, { rounds: 2, ...config }, seed);
    skipTo(table, 'scores');
    next(table);
    if (table.state.kind === kind) return table;
  }
  throw new Error(`No second round was ${kind}`);
}
/** Everyone votes for the target, who votes for somebody else. */
function accuse(table: Table, target: string): void {
  skipTo(table, 'vote');
  for (const seat of [...table.state.seats]) {
    table.move(seat, 'vote', seat === target ? others(table, seat)[0]! : target);
  }
}
const gains = (table: Table) =>
  Object.fromEntries(see(table, null, 'reveal').rows.map(({ seat, points }) => [seat, points]));

describe('the guest list', () => {
  test.each([4, 5, 6, 7, 8])('%i players: round one has one intruder', (players) => {
    for (let seed = 1; seed <= 30; seed++) {
      const table = begin(players, {}, seed);
      expect(table.state.kind).toBe('intruder');
      expect(having(table, 'intruder')).toHaveLength(1);
      expect(having(table, 'guest')).toHaveLength(players - 1);
      const names = Object.values(table.state.guests).map(({ character }) => character);
      expect(new Set(names).size).toBe(players);
      const invited = having(table, 'guest').map((seat) => table.state.guests[seat]!.character);
      const own = PLACES[table.state.place]!.guests;
      // Otherwise a character that fits anywhere would give the intruder away.
      expect(invited.some((name) => WANDERERS.includes(name))).toBe(true);
      expect(invited.some((name) => own.includes(name))).toBe(true);
      expect(WANDERERS).toContain(table.state.guests[having(table, 'intruder')[0]!]!.character);
    }
  });

  test('later rounds use every kind, and no pair of places comes back', () => {
    const kinds = new Set<string>();
    for (let seed = 1; seed <= 20; seed++) {
      const table = begin(5, { rounds: 5 }, seed);
      const pairs = new Set<number>();
      for (let round = 1; round <= 5; round++) {
        pairs.add(Math.floor(table.state.place / 2));
        if (round > 1) kinds.add(table.state.kind);
        if (round < 5) {
          skipTo(table, 'scores');
          next(table);
        }
      }
      expect(pairs.size).toBe(5);
    }
    expect([...kinds].sort()).toEqual(['fool', 'intruder', 'invited', 'lost']);
  });

  test.each(['lost', 'fool', 'invited'] as const)('eight different characters: %s', (kind) => {
    const names = Object.values(secondRound(kind, 8).state.guests).map((each) => each.character);
    expect(new Set(names).size).toBe(8);
    expect(names).not.toContain(undefined);
  });

  test('two intruders are an option, and need seven players', () => {
    expect(() => begin(6, { twoIntruders: true })).toThrow();
    const table = begin(7, { twoIntruders: true });
    const both = having(table, 'intruder');
    expect(both).toHaveLength(2);
    for (const seat of both) {
      expect(JSON.stringify(table.view(seat))).not.toContain(`"${both.find((s) => s !== seat)}"`);
    }
  });
});

describe('what each phone knows', () => {
  test('a guest sees the place, the intruder does not, and the display sees no card', () => {
    const table = begin();
    const place = PLACES[table.state.place]!.name;
    const [intruder] = having(table, 'intruder') as [string];
    expect(see(table, having(table, 'guest')[0]!, 'arrive').card).toMatchObject({
      part: 'guest',
      place,
    });
    expect(see(table, intruder, 'arrive').card).toMatchObject({ part: 'intruder', place: null });
    expect(see(table, null, 'arrive').card).toBeNull();
  });

  test('nothing tells the lost guest that they are lost', () => {
    const table = secondRound('lost');
    const [lost] = having(table, 'lost') as [string];
    for (const phase of ['arrive', 'feast', 'vote'] as const) {
      skipTo(table, phase);
      const { card } = see(table, lost, phase);
      expect(card).toMatchObject({
        part: 'guest',
        place: PLACES[twinOf(table.state.place)]!.name,
        ruledOut: [],
      });
      // The same phone if this really were the place, with a normal guest list.
      const honest = {
        ...table.state,
        kind: 'intruder' as const,
        place: twinOf(table.state.place),
        guests: { ...table.state.guests, [lost]: { ...table.state.guests[lost]!, part: 'guest' } },
      } as Table['state'];
      expect(game.view(honest, { kind: 'player', seat: lost })).toEqual(table.view(lost));
    }
  });

  test.each(['intruder', 'lost', 'fool', 'invited'] as const)(
    'before the vote is over, no other device can tell anything about a round of kind "%s"',
    (kind) => {
      const table = secondRound(kind, 5, { clues: true });
      for (const phase of ['arrive', 'feast', 'vote']) {
        skipTo(table, phase);
        const { state } = table;
        const secret = state.seats[0]!;
        for (const part of ['guest', 'lost', 'intruder', 'fool'] as const) {
          const guests = { ...state.guests, [secret]: { character: 'someone else', part } };
          for (const other of ['intruder', 'lost', 'fool', 'invited'] as const) {
            const changed = { ...state, kind: other, guests };
            for (const seat of [null, ...state.seats.slice(1)]) {
              const viewer = seat
                ? ({ kind: 'player', seat } as const)
                : { kind: 'public' as const };
              expect(game.view(changed, viewer)).toEqual(game.view(state, viewer));
            }
            expect(game.timers(changed)).toEqual(game.timers(state));
          }
        }
        // The display cannot tell the place either.
        const elsewhere = { ...state, place: (state.place + 5) % PLACES.length };
        expect(game.view(elsewhere, { kind: 'public' })).toEqual(table.view(null));
      }
    },
  );
});

describe('the feast', () => {
  test('starts once everyone has read their invitation', () => {
    const table = begin(4);
    for (const seat of ['p1', 'p2', 'p3']) table.move(seat, 'ready', true);
    expect(see(table, 'p1', 'arrive')).toMatchObject({ ready: 3, total: 4, yourReady: true });
    table.move('p4', 'ready', true);
    see(table, null, 'feast');
  });

  test('ends early when more than half want to vote, and they may change their minds', () => {
    const table = begin(4);
    skipTo(table, 'feast');
    table.move('p1', 'ready', true);
    table.move('p2', 'ready', true);
    table.move('p2', 'ready', false);
    table.move('p3', 'ready', true);
    expect(see(table, null, 'feast')).toMatchObject({ ready: 2, needed: 3 });
    table.move('p4', 'ready', true);
    see(table, null, 'vote');
  });

  test('phones offer questions, and other ones on request', () => {
    const table = begin();
    skipTo(table, 'feast');
    const before = see(table, 'p1', 'feast').ideas!;
    expect(before).toHaveLength(3);
    table.move('p1', 'ideas', true);
    const after = see(table, 'p1', 'feast').ideas!;
    expect(after.filter((idea) => before.includes(idea))).toEqual([]);
    expect(see(table, null, 'feast').ideas).toBeNull();
  });

  test('the host announces three different decrees, the same to everyone', () => {
    const table = begin(5, { feastSeconds: 240 });
    skipTo(table, 'feast');
    expect(see(table, null, 'feast').decree).toBeNull();
    const heard = [1, 2, 3].map((count) => {
      table.advance(60_000);
      const { decree } = see(table, null, 'feast');
      expect(table.state.decreed).toBe(count);
      expect(see(table, 'p1', 'feast').decree).toBe(decree);
      return decree;
    });
    expect(new Set(heard).size).toBe(3);
    table.advance(60_000);
    see(table, null, 'vote');
  });

  test('without decrees there are none', () => {
    const table = begin(5, { decrees: false });
    skipTo(table, 'feast');
    expect(table.session.timers).toHaveLength(1);
  });

  test('with clues, only the intruder learns where the feast is not', () => {
    const table = begin(5, { feastSeconds: 240, clues: true });
    skipTo(table, 'feast');
    const [intruder] = having(table, 'intruder') as [string];
    const place = PLACES[table.state.place]!.name;
    table.advance(40_000);
    expect(see(table, intruder, 'feast').card!.ruledOut).toHaveLength(3);
    while (table.view(null).phase === 'feast') {
      expect(see(table, intruder, 'feast').card!.ruledOut).not.toContain(place);
      for (const seat of having(table, 'guest')) {
        expect(see(table, seat, 'feast').card!.ruledOut).toEqual([]);
      }
      next(table);
    }
    expect(new Set(see(table, intruder, 'vote').card!.ruledOut).size).toBe(15);
  });
});

describe('the vote', () => {
  test('stays secret until everyone has voted', () => {
    const table = begin(4);
    skipTo(table, 'vote');
    table.move('p1', 'vote', 'p2');
    expect(see(table, 'p1', 'vote')).toMatchObject({ voted: 1, yourVote: 'p2', haveVoted: true });
    expect(see(table, 'p3', 'vote')).toMatchObject({ voted: 1, yourVote: null, haveVoted: false });
  });

  test('nobody votes for themselves, and round one has no vote of trust', () => {
    const table = begin(4);
    skipTo(table, 'vote');
    table.move('p1', 'vote', 'p1');
    table.move('p1', 'vote', null);
    expect(see(table, 'p1', 'vote')).toMatchObject({ haveVoted: false, mayTrust: false });
  });

  test('a tie, or a single vote, throws nobody out', () => {
    const table = begin(4);
    skipTo(table, 'vote');
    table.move('p1', 'vote', 'p2');
    table.move('p2', 'vote', 'p1');
    table.move('p3', 'vote', 'p2');
    table.move('p4', 'vote', 'p1');
    expect(see(table, null, 'reveal').thrown).toEqual([]);
    const alone = begin(4);
    skipTo(alone, 'vote');
    alone.move('p1', 'vote', 'p2');
    next(alone);
    expect(see(alone, null, 'reveal').thrown).toEqual([]);
  });

  test('trust wins against as many accusations', () => {
    const table = secondRound('invited', 4);
    skipTo(table, 'vote');
    table.move('p1', 'vote', 'p2');
    table.move('p3', 'vote', 'p2');
    table.move('p2', 'vote', null);
    table.move('p4', 'vote', null);
    expect(see(table, null, 'reveal').thrown).toEqual([]);
  });

  test('with two intruders, up to two can be thrown out', () => {
    const table = begin(7, { twoIntruders: true });
    const both = having(table, 'intruder');
    skipTo(table, 'vote');
    table.state.seats.forEach((seat, i) => {
      const target = both[i % 2]!;
      table.move(seat, 'vote', seat === target ? both[1 - (i % 2)]! : target);
    });
    expect([...see(table, null, 'guess').caught].sort()).toEqual([...both].sort());
  });
});

describe('scoring', () => {
  test('an intruder who escapes, and one guest who knew', () => {
    const table = begin(4);
    const [intruder] = having(table, 'intruder') as [string];
    const [knew, ...rest] = having(table, 'guest') as [string, ...string[]];
    skipTo(table, 'vote');
    table.move(knew, 'vote', intruder);
    table.move(intruder, 'vote', knew);
    for (const seat of rest) table.move(seat, 'vote', knew);
    expect(gains(table)).toEqual({
      [intruder]: POINTS.escape,
      [knew]: POINTS.rightVote,
      ...Object.fromEntries(rest.map((seat) => [seat, 0])),
    });
  });

  test.each([
    ['right', POINTS.namedPlace],
    ['wrong', 0],
  ])('a caught intruder makes the %s guess', (guess, points) => {
    const table = begin(5);
    const [intruder] = having(table, 'intruder') as [string];
    accuse(table, intruder);
    const { options } = see(table, intruder, 'guess');
    expect(options).toHaveLength(PLACES.length);
    expect(see(table, others(table, intruder)[0]!, 'guess').options).toBeNull();
    const { place } = table.state;
    table.move(others(table, intruder)[0]!, 'guess', place); // Not theirs to make.
    see(table, null, 'guess');
    table.move(intruder, 'guess', guess === 'right' ? place : twinOf(place));
    const earned = gains(table);
    expect(earned[intruder]).toBe(points);
    for (const seat of others(table, intruder)) {
      expect(earned[seat]).toBe(POINTS.rightVote + POINTS.rightTable);
    }
  });

  test('a caught lost guest learns it, and may still name the real place', () => {
    const table = secondRound('lost');
    const [lost] = having(table, 'lost') as [string];
    accuse(table, lost);
    const twin = twinOf(table.state.place);
    const { believed, options } = see(table, lost, 'guess');
    expect(believed).toBe(PLACES[twin]!.name);
    expect(options!.map(({ value }) => value)).not.toContain(twin);
    table.move(lost, 'guess', table.state.place);
    expect(gains(table)[lost]).toBe(POINTS.namedPlace);
    expect(see(table, null, 'reveal').mistakenFor).toBe(PLACES[twin]!.name);
  });

  test('the Fool scores only when thrown out, and then the intruder escapes', () => {
    const table = secondRound('fool');
    const [fool] = having(table, 'fool') as [string];
    const [intruder] = having(table, 'intruder') as [string];
    accuse(table, fool);
    const earned = gains(table);
    expect(earned[fool]).toBe(POINTS.foolThrown);
    expect(earned[intruder]).toBe(POINTS.escape);
    const other = secondRound('fool');
    accuse(other, intruder);
    other.move(intruder, 'guess', twinOf(other.state.place));
    expect(gains(other)[fool]).toBe(0);
  });

  test('when all were invited, trust pays', () => {
    const table = secondRound('invited', 4);
    skipTo(table, 'vote');
    expect(see(table, 'p1', 'vote').mayTrust).toBe(true);
    table.move('p1', 'vote', 'p2');
    for (const seat of ['p2', 'p3', 'p4']) table.move(seat, 'vote', null);
    const all = POINTS.rightVote + POINTS.rightTable;
    expect(gains(table)).toEqual({ p1: POINTS.rightTable, p2: all, p3: all, p4: all });
  });

  test('silence earns nothing for a vote', () => {
    const table = secondRound('invited', 4);
    skipTo(table, 'vote');
    next(table);
    expect(gains(table)).toEqual({ p1: 1, p2: 1, p3: 1, p4: 1 });
  });
});

describe('leaving', () => {
  test.each(['arrive', 'feast', 'vote'])('the intruder leaves in %s: no points', (phase) => {
    const table = begin(5);
    skipTo(table, phase);
    const [intruder] = having(table, 'intruder') as [string];
    table.send({ type: 'removePlayer', seat: intruder });
    expect(see(table, null, 'reveal').fled).toBe(true);
    expect(Object.values(gains(table)).every((points) => points === 0)).toBe(true);
    next(table);
    next(table);
    expect(see(table, null, 'arrive').round).toBe(2);
  });

  test('a guest leaves: votes for them are dropped, and the rest go on', () => {
    const table = begin(5);
    skipTo(table, 'vote');
    const [gone, stays, ...rest] = having(table, 'guest') as [string, string, ...string[]];
    table.move(stays, 'vote', gone);
    table.send({ type: 'removePlayer', seat: gone });
    expect(see(table, stays, 'vote')).toMatchObject({ haveVoted: false, total: 4 });
    expect(see(table, rest[0]!, 'vote').choices).not.toContain(gone);
  });

  test('the last one we wait for leaves: the game moves on', () => {
    const table = begin(5);
    const [intruder] = having(table, 'intruder') as [string];
    accuse(table, intruder);
    table.send({ type: 'removePlayer', seat: intruder });
    see(table, null, 'reveal');
  });

  test('below three players the game ends', () => {
    const table = begin(4);
    for (const seat of having(table, 'guest').slice(0, 2)) {
      table.send({ type: 'removePlayer', seat });
    }
    expect(table.session.result).toMatchObject({ kind: 'ranked' });
  });
});

test('the game ends by itself, and ranks by points', () => {
  const table = begin(4, { rounds: 1 });
  const [intruder] = having(table, 'intruder') as [string];
  table.runTimers();
  const { result } = table.session;
  if (result?.kind !== 'ranked') throw new Error('Expected ranks');
  expect(result.ranks.find(({ seat }) => seat === intruder)!.rank).toBe(1);
  expect(result.ranks.filter(({ rank }) => rank === 2)).toHaveLength(3);
});
