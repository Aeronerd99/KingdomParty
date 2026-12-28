import { checkGame, startTestGame } from '@kingdom-party/sdk/testing';
import { describe, expect, test } from 'vitest';
import { linesFrom, type Ink } from './drawing.ts';
import { isRight } from './guesses.ts';
import game from './index.ts';
import { WORDS } from './words.ts';

const begin = (players = 4, config: object = {}, seed = 1) =>
  startTestGame({ game, players, config, seed });
type Table = ReturnType<typeof begin>;
const see = <Phase extends string>(table: Table, seat: string | null, phase: Phase) => {
  const view = table.view(seat);
  expect(view.phase).toBe(phase);
  return view as Extract<typeof view, { phase: Phase }>;
};
const artist = (table: Table) => table.state.artist;
const others = (table: Table) => table.state.seats.filter((seat) => seat !== artist(table));
const word = (table: Table) => WORDS[table.state.card!]![0]!;
/** The artist takes the first word offered. */
function drawing(players = 4, config: object = {}, seed = 1): Table {
  const table = begin(players, config, seed);
  table.move(artist(table), 'pick', 0);
  return table;
}
const line = (stroke: number, ...points: number[]): Ink => ({
  stroke,
  color: 'ink',
  pen: 'thin',
  points,
});

describe('choosing', () => {
  test('only the artist sees the three words on offer', () => {
    const table = begin();
    const { choices } = see(table, artist(table), 'choose');
    expect(choices).toHaveLength(3);
    for (const seat of [null, ...others(table)]) {
      const view = JSON.stringify(table.frame(seat));
      expect(see(table, seat, 'choose').choices).toBeNull();
      for (const choice of choices!) expect(view).not.toContain(`"${choice}"`);
    }
  });
  test('the choice opens the drawing; nobody else can choose', () => {
    const table = begin();
    const before = table.state;
    table.move(others(table)[0]!, 'pick', 0);
    expect(table.state).toEqual(before);
    const { choices } = see(table, artist(table), 'choose');
    table.move(artist(table), 'pick', 2);
    expect(see(table, artist(table), 'draw').word).toBe(choices![2]);
  });
  test('an artist who does not choose gets the first', () => {
    const table = begin();
    const { choices } = see(table, artist(table), 'choose');
    table.advance(15_000);
    expect(see(table, artist(table), 'draw').word).toBe(choices![0]);
  });
});

describe('drawing', () => {
  test('others see the length of the word, never the word', () => {
    const table = drawing();
    const lengths = word(table)
      .split(' ')
      .map(({ length }) => length);
    for (const seat of [null, ...others(table)]) {
      const view = see(table, seat, 'draw');
      expect(view).toMatchObject({ word: null, lengths });
      expect(JSON.stringify(view)).not.toContain(word(table));
    }
  });
  test('only the artist may draw, and only now', () => {
    const table = begin();
    const [a, b] = [artist(table), others(table)[0]!];
    expect(() => table.stream(a, line(0, 1, 1))).toThrow('not-allowed');
    table.move(a, 'pick', 0);
    table.stream(a, line(0, 1, 1));
    expect(() => table.stream(b, line(0, 1, 1))).toThrow('not-allowed');
    expect(() => table.stream(a, line(0, 1, 1001))).toThrow('invalid-move');
    expect(() => table.stream(a, line(0, 1, 1, 2))).toThrow('invalid-move');
  });
  test('the finished drawing is kept for the reveal, and gone after it', () => {
    const table = drawing();
    table.stream(artist(table), line(0, 1, 1, 5, 5));
    table.stream(artist(table), line(0, 5, 5, 9, 9));
    expect(table.state.drawing).toEqual([]);
    table.advance(80_000);
    expect(see(table, null, 'reveal').drawing).toEqual([line(0, 1, 1, 5, 5, 9, 9)]);
    table.advance(12_000);
    expect(table.state.drawing).toEqual([]);
  });
  test('undo takes back one line, and clear all of them', () => {
    const [a, b, c] = [line(0, 1, 1), line(1, 2, 2), line(2, 3, 3)];
    expect(linesFrom([a, b, { do: 'undo' }, c])).toEqual([a, c]);
    expect(linesFrom([a, b, { do: 'clear' }, c])).toEqual([c]);
    expect(linesFrom([{ do: 'undo' }, a])).toEqual([a]);
  });
});

describe('guessing', () => {
  test('wrong guesses are shown to everyone, and right ones only as a name', () => {
    const table = drawing();
    const [b, c] = others(table) as [string, string, string];
    table.move(b, 'guess', 'zog');
    table.move(c, 'guess', word(table));
    for (const seat of [null, b, artist(table)]) {
      const view = see(table, seat, 'draw');
      expect(view.guesses).toEqual([{ seat: b, text: 'zog' }]);
      expect(view.solved).toEqual([c]);
    }
    expect(see(table, b, 'draw').word).toBeNull();
    expect(see(table, c, 'draw').word).toBe(word(table));
  });
  test('each right guess can be heard, and a wrong one cannot', () => {
    const table = drawing();
    const sounds = () => see(table, null, 'draw').cues.filter(({ kind }) => kind === 'sound');
    const [b, c] = others(table) as [string, string];
    table.move(b, 'guess', 'certainly not this');
    expect(sounds()).toEqual([]);
    table.move(b, 'guess', word(table));
    const [first] = sounds();
    expect(first).toMatchObject({ name: 'success' });
    table.move(c, 'guess', word(table));
    expect(sounds()).toHaveLength(1);
    expect(sounds()[0]!.id).not.toBe(first!.id);
  });
  test('the artist, and whoever already knows it, cannot guess', () => {
    const table = drawing();
    const [b] = others(table) as [string];
    table.move(b, 'guess', word(table));
    const before = table.state;
    table.move(artist(table), 'guess', word(table));
    table.move(b, 'guess', `it is ${word(table)}`);
    expect(table.state).toEqual(before);
  });
  test('points: 3 for the first, 2 for the second, then 1; the artist gets 1 for each', () => {
    const table = drawing(5);
    const [b, c, d, e] = others(table) as [string, string, string, string];
    const drawer = artist(table);
    for (const seat of [b, c, d]) table.move(seat, 'guess', word(table));
    see(table, null, 'draw');
    table.advance(80_000);
    const { gains, scores, word: shown } = see(table, null, 'reveal');
    expect(shown).toBe(word(table));
    const points = Object.fromEntries(gains.map(({ seat, points }) => [seat, points]));
    expect(points).toEqual({ [b]: 3, [c]: 2, [d]: 1, [e]: 0, [drawer]: 3 });
    expect(scores).toEqual(gains);
  });
  test('it ends as soon as everyone knows', () => {
    const table = drawing();
    for (const seat of others(table)) table.move(seat, 'guess', word(table));
    see(table, null, 'reveal');
  });

  const card = (name: string) => WORDS.findIndex((names) => names[0] === name);
  test.each([
    ['Dragon', 'dragon'],
    ['a dragon!', 'dragon'],
    ['dragons', 'dragon'],
    ['draggon', 'dragon'],
    ['drgaon', 'dragon'],
    ['TreasureChest', 'treasure chest'],
    ['treasure', 'treasure chest'],
    ['bunny', 'rabbit'],
    ['donut', 'doughnut'],
    ['umbrela', 'umbrella'],
    ['yoyo', 'yo-yo'],
    ['cactuses', 'cactus', false],
    ['cow', 'crown', false],
    ['bat', 'cat', false],
    ['lamb', 'lamp', false],
    ['mermaid', 'dragon', false],
    ['bear', 'teddy bear', false],
    ['tow', 'tower', false],
    ['!!', 'dragon', false],
  ])('“%s” for “%s”', (guess, name, right = true) => {
    expect(card(name), name).toBeGreaterThanOrEqual(0);
    expect(isRight(guess, card(name))).toBe(right);
  });
});

describe('turns', () => {
  test('everyone draws the same number of times, and no word is offered twice', () => {
    const table = begin(4, { drawings: 2 });
    const artists: string[] = [];
    const offered: string[] = [];
    while (!table.session.result) {
      artists.push(artist(table));
      offered.push(...see(table, artist(table), 'choose').choices!);
      table.advance(15_000);
      table.advance(80_000);
      table.advance(12_000);
    }
    expect(artists).toHaveLength(8);
    for (const half of [artists.slice(0, 4), artists.slice(4)]) {
      expect([...half].sort()).toEqual(['p1', 'p2', 'p3', 'p4']);
    }
    expect(new Set(offered).size).toBe(24);
  });
  test('the most points win, and ties share', () => {
    const table = drawing(3, { drawings: 1 });
    const [b, c] = others(table) as [string, string];
    const drawer = artist(table);
    table.move(b, 'guess', word(table));
    table.move(c, 'guess', word(table));
    table.runTimers();
    expect(see(table, null, 'over').scores.map(({ points }) => points)).toEqual([3, 2, 2]);
    const { ranks } = table.session.result as { ranks: { seat: string; rank: number }[] };
    expect(Object.fromEntries(ranks.map(({ seat, rank }) => [seat, rank]))).toEqual({
      [b]: 1,
      [c]: 2,
      [drawer]: 2,
    });
  });
  test('nobody comes first without points', () => {
    const table = begin(3, { drawings: 1 });
    table.runTimers();
    expect(table.session.result).toMatchObject({ ranks: [{ rank: 2 }, { rank: 2 }, { rank: 2 }] });
  });
});

describe('phones that sleep and players who leave', () => {
  test('an artist who is away when their turn comes is passed over', () => {
    const table = begin();
    const next = table.state.turns[0]!;
    table.send({ type: 'playerAway', seat: next });
    table.advance(15_000);
    table.advance(80_000);
    table.advance(12_000);
    expect(artist(table)).not.toBe(next);
  });
  test('nobody waits for a guess from someone who is away', () => {
    const table = drawing();
    const [b, c, d] = others(table) as [string, string, string];
    table.move(b, 'guess', word(table));
    table.move(c, 'guess', word(table));
    table.send({ type: 'playerAway', seat: d });
    see(table, null, 'reveal');
  });
  test('but guessing goes on if nobody knows it yet', () => {
    const table = drawing();
    for (const seat of others(table)) table.send({ type: 'playerAway', seat });
    see(table, null, 'draw');
  });
  test('an artist who leaves ends their turn', () => {
    const choosing = begin();
    const first = artist(choosing);
    choosing.send({ type: 'removePlayer', seat: first });
    expect(artist(choosing)).not.toBe(first);
    see(choosing, null, 'choose');

    const table = drawing();
    table.stream(artist(table), line(0, 1, 1));
    table.send({ type: 'removePlayer', seat: artist(table) });
    expect(see(table, null, 'reveal').drawing).toHaveLength(1);
  });
  test('two cannot go on', () => {
    const table = drawing(3);
    table.send({ type: 'removePlayer', seat: others(table)[0]! });
    expect(table.session.result).not.toBeNull();
  });
});

describe('the word list', () => {
  test('has enough different words, all short enough for a phone', () => {
    const all = WORDS.flat();
    expect(WORDS.length).toBeGreaterThanOrEqual(200);
    expect(new Set(all).size).toBe(all.length);
    for (const each of all) expect(each).toMatch(/^[a-z][a-z -]{1,19}$/);
  });
  test('no word is right for another, so a guess is never right by accident', () => {
    WORDS.forEach((names, own) => {
      WORDS.forEach((_, card) => {
        if (card === own) return;
        for (const name of names) expect(isRight(name, card), `${name} / ${card}`).toBe(false);
      });
    });
  });
});

test('bots finish 500 games: no errors, same result on replay and after reloading', () => {
  const report = checkGame({
    game,
    games: 500,
    players: { min: 3, max: 8 },
    configs: [{ drawings: 1 }, { drawings: 2 }],
    // Wrong guesses are for everyone to laugh at.
    mayShare: ({ state }) => state.phase === 'draw',
    hasSecrets: false,
    streamer: (random): Ink =>
      random.next() < 0.1
        ? { do: random.pick(['undo', 'clear'] as const) }
        : line(random.int(0, 9), random.int(0, 1000), random.int(0, 1000)),
    bot({ view, seat, random }) {
      if (view.phase === 'choose' && view.choices) return { move: 'pick', data: random.int(0, 2) };
      if (view.phase !== 'draw' || view.artist === seat || view.word) return null;
      const length = view.lengths.reduce((sum, each) => sum + each, 0);
      const fits = WORDS.map(([name]) => name!).filter(
        (name) => name.replace(/ /g, '').length === length,
      );
      return { move: 'guess', data: random.pick(fits) };
    },
  });
  expect(report.finished).toBe(500);
}, 300_000);
