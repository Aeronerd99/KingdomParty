import { checkGame, startTestGame } from '@kingdom-party/sdk/testing';
import { describe, expect, test } from 'vitest';
import game from './index.ts';
import { WORDS } from './words.ts';

const begin = (players = 4, config: object = {}, seed = 1) =>
  startTestGame({ game, players, config, seed });
type Table = ReturnType<typeof begin>;

/** Stories that share no idea with each other or with any real meaning. */
const TALES = ['zog one', 'zog two', 'zog three', 'zog four', 'zog five', 'zog six'];
const SHOWN = TALES.map((tale) => tale.replace('z', 'Z'));

const real = (table: Table) => WORDS[table.state.card]!;
const see = <Phase extends string>(table: Table, seat: string | null, phase: Phase) => {
  const view = table.view(seat);
  expect(view.phase).toBe(phase);
  return view as Extract<typeof view, { phase: Phase }>;
};
/** Everyone writes; by default, a different story each. */
function write(table: Table, tales: Record<string, string> = {}): void {
  const { seats } = table.state;
  seats.forEach((seat, i) => table.move(seat, 'write', tales[seat] ?? TALES[i]!));
}
const optionOf = (table: Table, text: string) => {
  const { options } = see(table, null, 'vote');
  const id = options.findIndex((option) => option.toLowerCase() === text.toLowerCase());
  expect(id, text).toBeGreaterThanOrEqual(0);
  return id;
};
const truth = (table: Table) => optionOf(table, real(table).meaning);
/** Moves on through the timed reveals until this phase. */
function skipTo(table: Table, phase: string): void {
  for (let i = 0; table.view(null).phase !== phase; i++) {
    if (i > 20) throw new Error(`Never reached ${phase}`);
    table.advance(Math.min(...table.session.timers.map(({ remainingMs }) => remainingMs)));
  }
}

describe('writing', () => {
  test('everyone sees the word and its kind, but not the meaning', () => {
    const table = begin();
    const { word, kind, meaning } = real(table);
    for (const seat of [null, 'p1', 'p2', 'p3', 'p4']) {
      expect(table.view(seat)).toMatchObject({ phase: 'write', round: 1, word, kind });
      expect(JSON.stringify(table.frame(seat))).not.toContain(meaning);
    }
  });

  test('voting opens once everyone has written', () => {
    const table = begin(3);
    table.move('p1', 'write', 'zog one');
    table.move('p2', 'write', 'zog two');
    expect(see(table, 'p1', 'write')).toMatchObject({ written: 2, total: 3, yours: 'Zog one' });
    table.move('p3', 'write', 'zog three');
    expect(table.view(null).phase).toBe('vote');
  });

  test('a player may rewrite until everyone is done', () => {
    const table = begin(3);
    table.move('p1', 'write', 'zog one');
    table.move('p1', 'write', 'zog six');
    write(table, { p1: 'zog six' });
    const { options } = see(table, null, 'vote');
    expect(options).toContain('Zog six');
    expect(options).not.toContain('Zog one');
  });

  test('time running out opens the vote with what there is', () => {
    const table = begin(4, { writeSeconds: 60 });
    table.move('p1', 'write', 'zog one');
    table.advance(59_999);
    expect(table.view(null).phase).toBe('write');
    table.advance(1);
    expect(see(table, null, 'vote').options).toHaveLength(5);
  });

  test('empty or very long text is refused', () => {
    const table = begin();
    expect(() => table.move('p1', 'write', '   ')).toThrow(/Refused/);
    expect(() => table.move('p1', 'write', 'x'.repeat(101))).toThrow(/Refused/);
  });
});

describe('the answers to choose from', () => {
  const cases: [string, (table: Table) => void][] = [
    ['all different', (table) => write(table)],
    ['two alike', (table) => write(table, { p2: 'The Zogs: one!' })],
    ['one correct', (table) => write(table, { p1: real(table).meaning })],
    [
      'all correct',
      (table) => {
        const { meaning } = real(table);
        write(table, { p1: meaning, p2: meaning, p3: meaning, p4: meaning });
      },
    ],
    ['nobody wrote', (table) => table.advance(90_000)],
  ];
  test.each(cases)('there is always one more than there are players: %s', (_, act) => {
    for (let seed = 1; seed <= 20; seed++) {
      const table = begin(4, {}, seed);
      act(table);
      const { options } = see(table, null, 'vote');
      expect(options).toHaveLength(5);
      expect(new Set(options).size).toBe(5);
      truth(table);
    }
  });

  test('the real meaning is not always in the same place', () => {
    const places = new Set<number>();
    for (let seed = 1; seed <= 60; seed++) {
      const table = begin(4, {}, seed);
      write(table);
      places.add(truth(table));
    }
    expect(places.size).toBe(5);
  });

  test('the gaps are filled with meanings of other words of the same kind', () => {
    for (let seed = 1; seed <= 40; seed++) {
      const table = begin(4, {}, seed);
      const { kind } = real(table);
      table.advance(90_000);
      for (const option of see(table, null, 'vote').options) {
        const from = WORDS.find(({ meaning }) => meaning.toLowerCase() === option.toLowerCase());
        expect(from?.kind).toBe(kind);
      }
    }
  });

  test('two alike become one answer that belongs to both writers', () => {
    const table = begin();
    write(table, { p2: 'The Zogs: one!' });
    const shared = optionOf(table, 'zog one');
    expect(see(table, 'p1', 'vote').yours).toBe(shared);
    expect(see(table, 'p2', 'vote').yours).toBe(shared);
    table.move('p2', 'vote', shared);
    expect(see(table, 'p2', 'vote').yourVote).toBeNull();
    for (const seat of ['p3', 'p4']) table.move(seat, 'vote', shared);
    for (const seat of ['p1', 'p2']) table.move(seat, 'vote', truth(table));
    const fake = see(table, null, 'fake');
    expect(fake.answer).toMatchObject({ authors: ['p1', 'p2'], voters: ['p3', 'p4'] });
    skipTo(table, 'truth');
    expect(table.state.scores).toEqual({ p1: 4, p2: 4, p3: 0, p4: 0 });
  });

  test('a correct answer is left out, and only its writer is told, once voting opens', () => {
    const table = begin();
    const { meaning } = real(table);
    table.move('p1', 'write', `${meaning}!`);
    expect(JSON.stringify(table.view('p1'))).not.toContain('knew');
    write(table, { p1: `${meaning}!` });
    expect(see(table, 'p1', 'vote')).toMatchObject({ knew: true, yours: null });
    for (const seat of [null, 'p2', 'p3', 'p4']) {
      expect(see(table, seat, 'vote').knew).toBe(false);
    }
  });
});

describe('voting', () => {
  test('a player cannot vote for their own answer, or for one that is not there', () => {
    const table = begin();
    write(table);
    table.move('p1', 'vote', optionOf(table, 'zog one'));
    table.move('p2', 'vote', 5);
    expect(see(table, null, 'vote').voted).toBe(0);
  });

  test('a vote can be changed until everyone has voted', () => {
    const table = begin(3);
    write(table);
    table.move('p1', 'vote', optionOf(table, 'zog two'));
    table.move('p1', 'vote', truth(table));
    expect(see(table, 'p1', 'vote')).toMatchObject({ voted: 1, yourVote: truth(table) });
    const right = truth(table);
    for (const seat of ['p2', 'p3']) table.move(seat, 'vote', right);
    expect(see(table, null, 'truth').answer.voters).toEqual(['p1', 'p2', 'p3']);
  });

  test('time running out counts the votes made so far', () => {
    const table = begin(4, { voteSeconds: 30 });
    write(table);
    table.move('p1', 'vote', truth(table));
    table.advance(30_000);
    expect(see(table, null, 'truth').answer.voters).toEqual(['p1']);
  });
});

describe('the reveal', () => {
  /** p1 and p2 fall for p3; p3 falls for p1; p4 is right. */
  function voted() {
    const table = begin();
    write(table);
    const [one, three, right] = [
      optionOf(table, 'zog one'),
      optionOf(table, 'zog three'),
      truth(table),
    ];
    table.move('p1', 'vote', three);
    table.move('p2', 'vote', three);
    table.move('p3', 'vote', one);
    table.move('p4', 'vote', right);
    return table;
  }

  test('shows the fakes that fooled someone, best last, then the truth, then the scores', () => {
    const table = voted();
    expect(see(table, null, 'fake').answer).toEqual({
      number: null,
      text: 'Zog one',
      authors: ['p1'],
      meaningOf: null,
      voters: ['p3'],
    });
    table.advance(7000);
    expect(see(table, null, 'fake').answer).toMatchObject({
      text: 'Zog three',
      voters: ['p1', 'p2'],
    });
    table.advance(7000);
    const end = see(table, null, 'truth');
    expect(end.answer).toMatchObject({ authors: [], voters: ['p4'] });
    expect(end.fakes.map(({ text }) => text).sort()).toEqual([...SHOWN.slice(0, 4)].sort());
    expect(end.gains).toEqual([
      { seat: 'p3', points: 2 },
      { seat: 'p4', points: 2 },
      { seat: 'p1', points: 1 },
      { seat: 'p2', points: 0 },
    ]);
    skipTo(table, 'scores');
    skipTo(table, 'write');
    expect(see(table, null, 'write').round).toBe(2);
  });

  test('says which word a filled-in meaning really belongs to', () => {
    const table = begin(3);
    table.advance(90_000);
    const right = truth(table);
    for (const seat of ['p1', 'p2', 'p3']) table.move(seat, 'vote', right === 0 ? 1 : 0);
    const { answer } = see(table, null, 'fake');
    const from = WORDS.find(({ word }) => word === answer.meaningOf);
    expect(answer.authors).toEqual([]);
    expect(from?.meaning.toLowerCase()).toBe(answer.text.toLowerCase());
  });
});

describe('scoring', () => {
  test('finding the truth: 2. Each player fooled: 1. Writing the truth: 1 more', () => {
    const table = begin();
    write(table, { p1: real(table).meaning });
    const [two, right] = [optionOf(table, 'zog two'), truth(table)];
    table.move('p1', 'vote', right);
    table.move('p2', 'vote', right);
    table.move('p3', 'vote', two);
    table.move('p4', 'vote', two);
    expect(table.state.scores).toEqual({ p1: 3, p2: 4, p3: 0, p4: 0 });
  });

  test('after the last round the players are ranked, and ties share a rank', () => {
    const table = begin(4, { rounds: 1 });
    write(table);
    const [one, right] = [optionOf(table, 'zog one'), truth(table)];
    table.move('p1', 'vote', right);
    table.move('p2', 'vote', right);
    table.move('p3', 'vote', right);
    table.move('p4', 'vote', one);
    skipTo(table, 'over');
    expect(table.session.result).toEqual({
      kind: 'ranked',
      ranks: [
        { seat: 'p1', rank: 1 },
        { seat: 'p2', rank: 2 },
        { seat: 'p3', rank: 2 },
        { seat: 'p4', rank: 4 },
      ],
    });
  });

  test('nobody comes first if nobody scored', () => {
    const table = begin(3, { rounds: 1 });
    table.runTimers();
    expect(table.session.result).toMatchObject({ ranks: [{ rank: 2 }, { rank: 2 }, { rank: 2 }] });
  });
});

describe('leaving', () => {
  test('removing the last writer opens the vote, without their answer', () => {
    const table = begin(4);
    for (const seat of ['p1', 'p2', 'p3']) table.move(seat, 'write', TALES[Number(seat[1]) - 1]!);
    table.send({ type: 'removePlayer', seat: 'p4' });
    expect(see(table, null, 'vote').options).toHaveLength(4);
  });

  test('removing a voter takes back their vote, and their answer stays', () => {
    const table = begin(4);
    write(table);
    const [four, right] = [optionOf(table, 'zog four'), truth(table)];
    table.move('p4', 'vote', right);
    table.send({ type: 'removePlayer', seat: 'p4' });
    expect(see(table, null, 'vote')).toMatchObject({ voted: 0, total: 3 });
    for (const seat of ['p1', 'p2', 'p3']) table.move(seat, 'vote', four);
    expect(see(table, null, 'fake').answer).toMatchObject({ authors: ['p4'] });
    expect(table.state.scores).toEqual({ p1: 0, p2: 0, p3: 0 });
  });

  test('the game ends when fewer than two players are left', () => {
    const table = begin(3);
    table.send({ type: 'removePlayer', seat: 'p1' });
    expect(table.session.result).toBeNull();
    table.send({ type: 'removePlayer', seat: 'p2' });
    expect(table.session.result).toEqual({ kind: 'ranked', ranks: [{ seat: 'p3', rank: 2 }] });
  });
});

describe('secrecy', () => {
  const seats = [null, 'p1', 'p2', 'p3', 'p4'] as const;
  const viewerOf = (seat: string | null) =>
    seat ? ({ kind: 'player', seat } as const) : ({ kind: 'public' } as const);

  test('while voting, nobody can tell who wrote which answer, or which is real', () => {
    for (let seed = 1; seed <= 20; seed++) {
      const table = begin(4, {}, seed);
      write(table, { p1: seed % 2 ? real(table).meaning : 'zog two' });
      const { state } = table;
      for (const seat of seats) {
        // Everything about the other answers changes except their words.
        const options = state.options.map((option) =>
          option.authors.includes(seat ?? '')
            ? { ...option, authors: [seat!] }
            : { ...option, authors: ['p9'], source: 'player' as const, meaningOf: null },
        );
        expect(game.view({ ...state, options }, viewerOf(seat))).toEqual(
          game.view(state, viewerOf(seat)),
        );
      }
    }
  });

  test('while the fakes are shown, nothing is said about the others or the truth', () => {
    const table = begin();
    write(table);
    const [one, two] = [optionOf(table, 'zog one'), optionOf(table, 'zog two')];
    for (const seat of ['p2', 'p3', 'p4']) table.move(seat, 'vote', one);
    table.move('p1', 'vote', two);
    const { state } = table;
    expect(see(table, null, 'fake').answer.text).toBe('Zog two');
    const options = state.options.map((option, id) =>
      id === two ? option : { ...option, text: 'changed', authors: ['p9'] },
    );
    const changed = { ...state, options, scores: { p1: 9 }, gains: { p1: 9 } };
    for (const seat of seats) {
      expect(game.view(changed, viewerOf(seat))).toEqual(game.view(state, viewerOf(seat)));
    }
  });
});

describe('answers read aloud', () => {
  const aloud = (players = 4) => begin(players, { readAloud: true });
  const lines = (table: Table, seat: string | null = null) =>
    table.view(seat).cues.flatMap((cue) => (cue.kind === 'narration' ? [cue.text] : []));

  test('it is off unless chosen, and then nothing is said', () => {
    const table = begin();
    expect(lines(table)).toEqual([]);
    write(table);
    expect(lines(table)).toEqual([]);
  });

  test('screens show only numbers while voting, and the voice says every answer in order', () => {
    const table = aloud();
    write(table, { p1: 'zogg wunn' });
    for (const seat of [null, 'p1', 'p2', 'p3', 'p4']) {
      const { cues, ...shown } = see(table, seat, 'vote');
      expect(shown.options).toEqual(['Answer 1', 'Answer 2', 'Answer 3', 'Answer 4', 'Answer 5']);
      expect(JSON.stringify(shown)).not.toMatch(/zog/i);
      expect(new Set(cues.map(({ id }) => id)).size).toBe(cues.length);
    }
    expect(lines(table).slice(1)).toEqual(
      table.state.options.map(({ text }, id) => `Answer ${id + 1}: ${text}.`),
    );
  });

  test('the voice can be switched on before the first vote', () => {
    const table = aloud();
    expect(lines(table)).toEqual([expect.stringContaining(real(table).word)]);
    expect(lines(table).join()).not.toContain(real(table).meaning);
  });

  test('the time to vote grows by the time it takes to read', () => {
    const wait = (table: Table) => {
      write(table);
      return table.session.timers[0]!.remainingMs;
    };
    expect(wait(begin())).toBe(45_000);
    expect(wait(aloud())).toBeGreaterThan(45_000 + 5 * 2000);
  });

  test('the reveal gives each answer’s number as well as its words', () => {
    const table = aloud(3);
    write(table);
    const id = table.state.options.findIndex(({ text }) => text === 'Zog one');
    for (const seat of ['p2', 'p3']) table.move(seat, 'vote', id);
    skipTo(table, 'fake');
    expect(see(table, null, 'fake').answer).toMatchObject({ number: id + 1, text: 'Zog one' });
    expect(lines(table)).toEqual([`Answer ${id + 1} is a tall tale!`]);
  });
});

test('a word never comes back in the same game', () => {
  const table = begin(10, { rounds: 10 });
  const seen = new Set<string>();
  for (let round = 1; round <= 10; round++) {
    seen.add(real(table).word);
    table.advance(90_000);
    for (const { meaningOf } of table.state.options) if (meaningOf) seen.add(meaningOf);
    if (round < 10) {
      skipTo(table, 'scores');
      skipTo(table, 'write');
    }
  }
  expect(seen.size).toBe(110);
});

test('bots finish 1,000 games: no errors, no leaks, same result on replay and after reloading', () => {
  const meanings = new Map(WORDS.map(({ word, meaning }) => [word, meaning]));
  const report = checkGame({
    game,
    games: 1000,
    players: { min: 3, max: 8 },
    configs: [{ rounds: 1 }, { rounds: 2, readAloud: true }],
    bot({ view, random }) {
      if (view.phase === 'write' && view.yours === null) {
        const data = random.next() < 0.2 ? meanings.get(view.word)! : random.pick(TALES);
        return { move: 'write', data };
      }
      if (view.phase === 'vote' && view.yourVote === null) {
        const ids = view.options.map((_, id) => id).filter((id) => id !== view.yours);
        return { move: 'vote', data: random.pick(ids) };
      }
      return null;
    },
  });
  expect(report.finished).toBe(1000);
  expect(report.secretsChecked).toBeGreaterThan(1000);
}, 300_000);
