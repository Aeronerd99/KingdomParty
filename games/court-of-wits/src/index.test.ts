import { startTestGame } from '@kingdom-party/sdk/testing';
import { describe, expect, test } from 'vitest';
import game from './index.ts';
import { ROLES } from './roles.ts';

const begin = (players = 4, config: object = {}, seed = 1) =>
  startTestGame({ game, players, config, seed });
type Table = ReturnType<typeof begin>;

const see = <Phase extends string>(table: Table, seat: string | null, phase: Phase) => {
  const view = table.view(seat);
  expect(view.phase).toBe(phase);
  return view as Extract<typeof view, { phase: Phase }>;
};
const answerOf = (seat: string, slot: number) => `zog ${seat} ${slot}`;
/** Everyone answers both prompts, except for the seats that stay silent. */
function write(table: Table, silent: string[] = []): void {
  for (const seat of [...table.state.seats]) {
    if (silent.includes(seat)) continue;
    for (const slot of [0, 1]) table.move(seat, 'write', { slot, text: answerOf(seat, slot) });
  }
}
/** The duel being judged, with its secrets. */
function duel(table: Table) {
  const { sides, choices } = table.state.duels[table.state.duel]!;
  const authors = sides.map(({ seat }) => seat);
  return {
    sides,
    authors,
    judges: table.state.seats.filter((seat) => !authors.includes(seat)),
    right: sides.map(({ role }) => choices.indexOf(role)),
    wrong: choices.flatMap((role, i) => (sides.some((side) => side.role === role) ? [] : [i])),
  };
}
function judge(table: Table, seat: string, favorite: number, roles: (number | undefined)[]): void {
  roles.forEach((role, side) => {
    if (role !== undefined) table.move(seat, 'match', { side, role });
  });
  table.move(seat, 'favorite', favorite);
}
const next = (table: Table) =>
  table.advance(Math.min(...table.session.timers.map(({ remainingMs }) => remainingMs)));
function skipTo(table: Table, phase: string): void {
  for (let i = 0; table.view(null).phase !== phase; i++) {
    if (i > 40) throw new Error(`Never reached ${phase}`);
    next(table);
  }
}

describe('dealing', () => {
  test.each([4, 5, 6, 7, 8])('%i players: two duels each, against different people', (players) => {
    for (let seed = 1; seed <= 30; seed++) {
      const { duels, seats } = begin(players, {}, seed).state;
      expect(duels).toHaveLength(players);
      const sides = duels.flatMap((each) => each.sides);
      for (const seat of seats) {
        expect(sides.filter((side) => side.seat === seat)).toHaveLength(2);
      }
      const pairs = duels.map((each) =>
        each.sides
          .map(({ seat }) => seat)
          .sort()
          .join(),
      );
      expect(new Set(pairs).size).toBe(players);
      for (const pair of pairs) expect(new Set(pair.split(',')).size).toBe(2);
      expect(new Set(sides.map(({ role }) => role)).size).toBe(players * 2);
      expect(new Set(duels.map(({ prompt }) => prompt)).size).toBe(players);
    }
  });

  test('nobody plays the same role twice, and no prompt comes back', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const table = begin(8, { rounds: 3 }, seed);
      const parts: string[] = [];
      const prompts: number[] = [];
      for (let round = 1; round <= 3; round++) {
        for (const { sides, prompt } of table.state.duels) {
          prompts.push(prompt);
          parts.push(...sides.map(({ seat, role }) => `${seat} ${role}`));
        }
        if (round < 3) {
          skipTo(table, 'scores');
          next(table);
        }
      }
      expect(new Set(parts).size).toBe(48);
      expect(new Set(prompts).size).toBe(24);
    }
  });
});

describe('writing', () => {
  test('a player sees their two prompts and roles, and the display sees neither', () => {
    const table = begin();
    const { yours } = see(table, 'p1', 'write');
    expect(yours).toHaveLength(2);
    for (const { role, hint } of yours!) expect(ROLES).toContainEqual({ name: role, hint });
    expect(see(table, null, 'write').yours).toBeNull();
  });

  test('judging opens once everyone has written both answers', () => {
    const table = begin();
    write(table, ['p4']);
    table.move('p4', 'write', { slot: 0, text: 'zog' });
    expect(see(table, null, 'write')).toMatchObject({ done: 3, total: 4 });
    table.move('p4', 'write', { slot: 1, text: 'zog' });
    see(table, null, 'judge');
  });

  test('an answer can be replaced until everyone is done', () => {
    const table = begin();
    table.move('p1', 'write', { slot: 0, text: 'first' });
    table.move('p1', 'write', { slot: 0, text: 'second   try?!' });
    expect(see(table, 'p1', 'write').yours![0]).toMatchObject({ answer: 'second try?!' });
  });

  test('an answer with the name of the role is refused, and the last good one stays', () => {
    const table = begin();
    const { avoid } = see(table, 'p1', 'write').yours![0]!;
    table.move('p1', 'write', { slot: 0, text: `I am a ${avoid.toUpperCase()}!` });
    expect(see(table, 'p1', 'write').yours![0]).toMatchObject({ answer: null, refused: true });
    table.move('p1', 'write', { slot: 0, text: 'zog' });
    expect(see(table, 'p1', 'write').yours![0]).toMatchObject({ answer: 'zog', refused: false });
    table.move('p1', 'write', { slot: 0, text: `the ${avoid}’s hat` });
    expect(see(table, 'p1', 'write').yours![0]).toMatchObject({ answer: 'zog', refused: true });
  });

  test('empty or very long text is refused', () => {
    const table = begin();
    expect(() => table.move('p1', 'write', { slot: 0, text: '  ' })).toThrow(/Refused/);
    expect(() => table.move('p1', 'write', { slot: 0, text: 'x'.repeat(101) })).toThrow(/Refused/);
  });
});

describe('judging', () => {
  test('there are four roles to choose from: the two real ones and two others', () => {
    for (let seed = 1; seed <= 30; seed++) {
      const table = begin(8, {}, seed);
      write(table);
      const shown = new Set<string>();
      for (let i = 0; i < 8; i++) {
        const { choices } = see(table, null, 'judge');
        const { sides, wrong } = duel(table);
        expect(new Set(choices).size).toBe(4);
        for (const { role } of sides) expect(choices).toContain(ROLES[role]!.name);
        // A role that was already revealed in this round would be an obvious decoy.
        for (const i of wrong) expect(shown).not.toContain(choices[i]);
        for (const { role } of sides) shown.add(ROLES[role]!.name);
        next(table);
        next(table);
      }
    }
  });

  test('the two who wrote cannot judge', () => {
    const table = begin();
    write(table);
    const [author] = duel(table).authors;
    judge(table, author!, 0, [0, 1]);
    expect(see(table, author!, 'judge')).toMatchObject({
      judging: false,
      favorite: null,
      matches: [null, null],
      yours: { side: 0 },
      judged: 0,
      judges: 2,
    });
  });

  test('a role can be given to one answer only', () => {
    const table = begin();
    write(table);
    const [seat] = duel(table).judges;
    table.move(seat!, 'match', { side: 0, role: 2 });
    table.move(seat!, 'match', { side: 1, role: 2 });
    expect(see(table, seat!, 'judge').matches).toEqual([null, 2]);
    table.move(seat!, 'match', { side: 0, role: 4 });
    expect(see(table, seat!, 'judge').matches).toEqual([null, 2]);
  });

  test('the reveal opens when every judge has done all three things', () => {
    const table = begin();
    write(table);
    const { judges, right } = duel(table);
    judge(table, judges[0]!, 0, right);
    judge(table, judges[1]!, 0, [right[0]]);
    expect(see(table, null, 'judge').judged).toBe(1);
    table.move(judges[1]!, 'match', { side: 1, role: right[1]! });
    see(table, null, 'reveal');
  });
});

describe('scoring', () => {
  test('a favorite is worth 3 with the role recognized and 1 without; each match is worth 1', () => {
    const table = begin(5);
    write(table);
    const { authors, judges, right, wrong } = duel(table);
    judge(table, judges[0]!, 0, right);
    judge(table, judges[1]!, 0, [wrong[0], right[1]]);
    judge(table, judges[2]!, 1, [wrong[0], wrong[1]]);
    expect(table.state.scores).toEqual({
      [authors[0]!]: 4,
      [authors[1]!]: 1,
      [judges[0]!]: 2,
      [judges[1]!]: 1,
      [judges[2]!]: 0,
    });
    const { sides, gains } = see(table, null, 'reveal');
    expect(sides[0]).toMatchObject({
      seat: authors[0],
      points: 4,
      votes: [
        { seat: judges[0], knew: true },
        { seat: judges[1], knew: false },
      ],
      knownTo: [judges[0]],
    });
    expect(gains[0]).toEqual({ seat: authors[0], points: 4 });
  });

  test('time running out counts what was chosen', () => {
    const table = begin();
    write(table);
    const { authors, judges } = duel(table);
    table.move(judges[0]!, 'favorite', 1);
    table.advance(45_000);
    see(table, null, 'reveal');
    expect(table.state.scores[authors[1]!]).toBe(1);
  });

  test('the last of several rounds counts double', () => {
    const points = (rounds: number, skip: number) => {
      const table = begin(4, { rounds });
      for (let i = 0; i < skip; i++) {
        skipTo(table, 'scores');
        next(table);
      }
      write(table);
      const { authors, judges, right } = duel(table);
      judge(table, judges[0]!, 0, right);
      next(table);
      return [table.state.scores[authors[0]!], table.state.scores[judges[0]!]];
    };
    expect(points(2, 0)).toEqual([3, 2]);
    expect(points(2, 1)).toEqual([6, 4]);
    expect(points(1, 0)).toEqual([3, 2]);
  });

  test('ranks at the end, with ties, and nobody first if nobody scored', () => {
    const table = begin(4, { rounds: 1 });
    write(table);
    const { authors, judges, right } = duel(table);
    judge(table, judges[0]!, 0, right);
    judge(table, judges[1]!, 0, right);
    skipTo(table, 'over');
    const { result } = table.session;
    const ranks = result?.kind === 'ranked' ? result.ranks : [];
    const rank = (seat?: string) => ranks.find((each) => each.seat === seat)?.rank;
    expect([...authors, ...judges].map(rank)).toEqual([1, 4, 2, 2]);

    const quiet = begin(4, { rounds: 1 });
    quiet.runTimers();
    expect(quiet.session.result).toMatchObject({
      ranks: [{ rank: 2 }, { rank: 2 }, { rank: 2 }, { rank: 2 }],
    });
  });
});

describe('missing answers', () => {
  test('a lone answer earns 2 for each judge who recognizes the role', () => {
    const table = begin(4);
    write(table, ['p1']);
    next(table);
    while (!duel(table).authors.includes('p1')) {
      next(table);
      next(table);
    }
    const { sides, judges, right, wrong } = duel(table);
    const side = sides.findIndex(({ seat }) => seat !== 'p1');
    const before = { ...table.state.scores };
    expect(see(table, null, 'judge').answers[1 - side]).toBeNull();
    table.move(judges[0]!, 'favorite', side);
    expect(see(table, judges[0]!, 'judge').favorite).toBeNull();
    table.move(judges[0]!, 'match', { side: 1 - side, role: right[1 - side]! });
    table.move(judges[0]!, 'match', { side, role: right[side]! });
    table.move(judges[1]!, 'match', { side, role: wrong[0]! });
    see(table, null, 'reveal');
    const gained = (seat: string) => table.state.scores[seat]! - before[seat]!;
    expect(gained(sides[side]!.seat)).toBe(2);
    expect([gained('p1'), gained(judges[0]!), gained(judges[1]!)]).toEqual([0, 1, 0]);
  });

  test('a duel without answers is left out, and so is a round without any', () => {
    const table = begin(4);
    const { sides } = table.state.duels[0]!;
    write(
      table,
      sides.map(({ seat }) => seat),
    );
    next(table);
    expect(see(table, null, 'judge').duels).toBe(3);

    const empty = begin(4);
    next(empty);
    see(empty, null, 'scores');
  });
});

describe('leaving', () => {
  test('the last writer leaving opens the judging', () => {
    const table = begin(5);
    write(table, ['p5']);
    table.send({ type: 'removePlayer', seat: 'p5' });
    see(table, null, 'judge');
  });

  test('the last judge leaving opens the reveal, without their choices', () => {
    const table = begin(5);
    write(table);
    const { authors, judges, right } = duel(table);
    table.move(judges[0]!, 'favorite', 0);
    judge(table, judges[1]!, 1, right);
    judge(table, judges[2]!, 1, right);
    table.send({ type: 'removePlayer', seat: judges[0]! });
    see(table, null, 'reveal');
    expect(table.state.scores[authors[0]!]).toBe(0);
  });

  test('an answer stays when its author leaves during the judging', () => {
    const table = begin(5);
    write(table);
    const { authors, judges, right } = duel(table);
    table.send({ type: 'removePlayer', seat: authors[0]! });
    for (const seat of judges) judge(table, seat, 0, right);
    expect(see(table, null, 'reveal').sides[0]!.seat).toBe(authors[0]);
    expect(Object.keys(table.state.scores)).not.toContain(authors[0]);
  });

  test('three can go on, and two cannot', () => {
    const table = begin(4);
    table.send({ type: 'removePlayer', seat: 'p1' });
    expect(table.session.result).toBeNull();
    table.send({ type: 'removePlayer', seat: 'p2' });
    expect(table.session.result).not.toBeNull();
  });
});

describe('secrecy', () => {
  const seats = [null, 'p1', 'p2', 'p3', 'p4', 'p5'];
  const viewerOf = (seat: string | null) =>
    seat ? ({ kind: 'player', seat } as const) : ({ kind: 'public' } as const);

  test('while writing, nobody sees anything of the others’ duels', () => {
    const { state } = begin(5);
    for (const seat of seats) {
      const duels = state.duels.map((each) => {
        const mine = each.sides.some((side) => side.seat === seat);
        const sides = each.sides.map((side) =>
          side.seat === seat ? side : { ...side, role: 0, text: null },
        );
        return { ...each, prompt: mine ? each.prompt : 0, sides };
      });
      expect(game.view({ ...state, duels }, viewerOf(seat))).toEqual(
        game.view(state, viewerOf(seat)),
      );
    }
  });

  test('while judging, nobody can tell who wrote what, as whom, or what comes later', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const table = begin(5, { readAloud: seed % 2 === 0 }, seed);
      write(table);
      for (let i = 0; i < 5; i++) {
        const { state } = table;
        const { authors, judges } = duel(table);
        const duels = state.duels.map((each, index) => {
          if (index < i) return each;
          const [one, two] = each.sides as [(typeof each.sides)[0], (typeof each.sides)[0]];
          if (index > i) return { ...each, prompt: 0, sides: [two, one], choices: [] };
          return {
            ...each,
            sides: [
              { ...one, seat: two.seat, role: two.role },
              { ...two, seat: one.seat, role: one.role },
            ],
          };
        });
        for (const seat of [null, ...judges]) {
          expect(game.view({ ...state, duels }, viewerOf(seat))).toEqual(
            game.view(state, viewerOf(seat)),
          );
        }
        // An author knows only their own part.
        const mine = see(table, authors[0]!, 'judge');
        expect(mine.yours).toEqual({ side: 0, role: ROLES[duel(table).sides[0]!.role]!.name });
        next(table);
        next(table);
      }
    }
  });
});

describe('read aloud', () => {
  const lines = (table: Table) =>
    table.view(null).cues.flatMap((cue) => (cue.kind === 'narration' ? [cue.text] : []));

  test('nothing is said unless it was chosen', () => {
    const table = begin();
    expect(lines(table)).toEqual([]);
    write(table);
    expect(lines(table)).toEqual([]);
  });

  test('screens show numbers, the voice says the words, and judges get longer', () => {
    const table = begin(4, { readAloud: true });
    expect(lines(table)).toHaveLength(1);
    write(table);
    for (const seat of [null, 'p1', 'p2', 'p3', 'p4']) {
      const { cues, ...shown } = see(table, seat, 'judge');
      expect(shown.answers).toEqual(['Answer 1', 'Answer 2']);
      expect(JSON.stringify(shown)).not.toContain('zog');
      expect(new Set(cues.map(({ id }) => id)).size).toBe(cues.length);
    }
    const [one, two] = duel(table).sides;
    expect(lines(table).slice(1)).toEqual([`Answer 1: ${one!.text}`, `Answer 2: ${two!.text}`]);
    expect(table.session.timers[0]!.remainingMs).toBeGreaterThan(50_000);
    next(table);
    expect(see(table, null, 'reveal').sides[0]!.text).toBe(one!.text);
  });
});
