// The Treasurer asks for a number, everyone guesses, and then everyone bets on the guesses.
// Knowing the answer helps less than knowing whom at the table to believe.
import { defineGame, z, type Context, type Cue } from '@kingdom-party/sdk';
import {
  ANTE,
  FEWEST_NUMBERS,
  FLOOR,
  FORGED,
  FORGER_FROM,
  HIGHEST_GUESS,
  inWords,
  LOW_ODDS,
  MOST_BANNERS,
  MOST_BET,
  START,
} from './constants.ts';
import { FACTS } from './facts.ts';
import { TABLE } from './table.ts';

/** A question is about the players themselves, or about the world. */
export type Kind = 'table' | 'fact';
export type Phase = 'count' | 'guess' | 'bet' | 'reveal' | 'over';

export interface Banner {
  /** Null for “lower than all of these”. */
  guess: number | null;
  /** What it pays for each gold bet, besides the bet itself. */
  odds: number;
  /** Who wrote it. */
  seats: string[];
}
interface Stake {
  banner: number;
  gold: number;
}
export interface Bet {
  on: Stake[];
  /** On the last question, any gold left over: doubled if right, lost if wrong. */
  stake: Stake | null;
}
/** What a question brought a player, or cost them. The ante was paid before it. */
export interface Gain {
  bets: number;
  pot: number;
  forged: number;
  staked: number;
}
interface Range {
  low: number;
  high: number;
}

interface State {
  step: string;
  phase: Phase;
  question: number;
  questions: number;
  betMs: number;
  doubleOrNothing: boolean;
  withForger: boolean;
  seats: string[];
  /** Questions already asked, in this game and before it. The newest is last. */
  used: Record<Kind, number[]>;
  kind: Kind;
  /** The question's position in its list. */
  item: number;
  /** What each player answered about themselves. Never shown to anyone else. */
  numbers: Record<string, number>;
  answer: number;
  /** Those who have yet to be the Forger come first. */
  forgers: string[];
  forger: string | null;
  range: Range | null;
  guesses: Record<string, number>;
  /** The antes, and those of earlier questions that nobody won. */
  pot: number;
  banners: Banner[];
  bets: Record<string, Bet>;
  /** The banner that won. */
  winner: number | null;
  gains: Record<string, Gain>;
  gold: Record<string, number>;
}

/** Everyone gets one when there is a Forger, so that looking at it gives nobody away. */
export type Note = { forger: false } | ({ forger: true } & Range);

export type View = {
  question: number;
  questions: number;
  kind: Kind;
  text: string;
  /** Whether the answer is a year. */
  year: boolean;
  pot: number;
  /** Whether each question has a Forger. */
  withForger: boolean;
  note: Note | null;
  cues: Cue[];
} & (
  | { phase: 'count'; most: number; yours: number | null; done: number; total: number }
  | {
      phase: 'guess';
      /** How many numbers the total is made of, for a question about the table. */
      counted: number | null;
      yours: number | null;
      done: number;
      total: number;
    }
  | {
      phase: 'bet';
      banners: Banner[];
      yours: Bet | null;
      gold: number;
      mayStake: boolean;
      done: number;
      total: number;
    }
  | {
      phase: 'reveal';
      answer: number;
      /** The article that a fact was checked against. */
      source: string | null;
      /** With who had gold on each. */
      banners: (Banner & { backers: string[] })[];
      winner: number | null;
      forger: string | null;
      rows: { seat: string; gold: number; gain: Gain }[];
    }
  | { phase: 'over'; scores: { seat: string; gold: number }[] }
);

const COUNT_MS = 40_000;
const GUESS_MS = 45_000;
const REVEAL_MS = 25_000;
const FEWEST = 3;

// --- Questions ---

const SIZE: Record<Kind, number> = { table: TABLE.length, fact: FACTS.length };

/** What earlier games asked. Anything that makes no sense is dropped. */
const Memory = z
  .object({
    table: z.array(z.unknown()).catch([]),
    fact: z.array(z.unknown()).catch([]),
  })
  .catch({ table: [], fact: [] });

function recall(memory: unknown): Record<Kind, number[]> {
  const found = Memory.parse(memory);
  const usable = (kind: Kind) => [
    ...new Set(
      found[kind].filter(
        (item): item is number =>
          Number.isInteger(item) && (item as number) >= 0 && (item as number) < SIZE[kind],
      ),
    ),
  ];
  return { table: usable('table'), fact: usable('fact') };
}

/** One that was never asked, or else the one asked longest ago. */
function draw(state: State, kind: Kind, ctx: Context): Pick<State, 'kind' | 'item' | 'used'> {
  const used = state.used[kind];
  const fresh = Array.from({ length: SIZE[kind] }, (_, i) => i).filter((i) => !used.includes(i));
  const item = fresh.length > 0 ? ctx.random.pick(fresh) : used[0]!;
  const others = used.filter((each) => each !== item);
  return { kind, item, used: { ...state.used, [kind]: [...others, item] } };
}

const textOf = ({ kind, item }: State) => (kind === 'table' ? TABLE[item]![0] : FACTS[item]![0]);
const isYear = ({ kind, item }: State) =>
  kind === 'fact' && FACTS[item]![0].startsWith('In what year');

// --- Banners ---

export function layBanners(guesses: Record<string, number>): Banner[] {
  const values = [...new Set(Object.values(guesses))].sort((a, b) => a - b);
  const middle = (values.length - 1) / 2;
  const banners: Banner[] = values.map((guess, i) => ({
    guess,
    // Without a middle, the two nearest are half a step from it and pay 3.
    odds: 2 + Math.ceil(Math.abs(i - middle)),
    seats: Object.keys(guesses).filter((seat) => guesses[seat] === guess),
  }));
  // No answer is below zero.
  if (values.length > 0 && values[0]! > 0) {
    banners.unshift({ guess: null, odds: LOW_ODDS, seats: [] });
  }
  return banners;
}

/** The closest without going over. */
export function winningBanner(banners: readonly Banner[], answer: number): number | null {
  const winner = banners.findLastIndex(({ guess }) => guess === null || guess <= answer);
  return winner === -1 ? null : winner;
}

// --- Moving through a question ---

function nextQuestion(state: State, ctx: Context): State {
  const question = state.question + 1;
  // Taking turns, and starting with the table.
  const kind = question % 2 === 1 ? 'table' : 'fact';
  const purse = (seat: string) => Math.max(FLOOR, state.gold[seat]!);
  const next: State = {
    ...state,
    ...draw(state, kind, ctx),
    gold: Object.fromEntries(state.seats.map((seat) => [seat, purse(seat) - ANTE])),
    pot: state.pot + state.seats.length * ANTE,
    question,
    numbers: {},
    answer: 0,
    forger: null,
    range: null,
    guesses: {},
    banners: [],
    bets: {},
    winner: null,
    gains: {},
  };
  return kind === 'table'
    ? { ...next, step: `question-${question}-count`, phase: 'count' }
    : openGuess(next, FACTS[next.item]![1], ctx);
}

/** Wide enough to leave doubt, and off to either side of the answer. */
function rangeAround(answer: number, year: boolean, ctx: Context): Range {
  const width = year ? 60 : Math.max(5, Math.round(answer * 0.5));
  const low = Math.max(0, answer - ctx.random.int(0, width));
  return { low, high: low + width };
}

function openGuess(state: State, answer: number, ctx: Context): State {
  const next: State = {
    ...state,
    answer,
    step: `question-${state.question}-guess`,
    phase: 'guess',
  };
  const [forger] = state.forgers;
  if (!state.withForger || !forger) return next;
  return {
    ...next,
    forger,
    forgers: [...state.forgers.slice(1), forger],
    range: rangeAround(answer, isYear(state), ctx),
  };
}

function closeCount(state: State, ctx: Context): State {
  const numbers = Object.values(state.numbers);
  if (numbers.length < FEWEST_NUMBERS) {
    const fact = { ...state, ...draw(state, 'fact', ctx), numbers: {} };
    return openGuess(fact, FACTS[fact.item]![1], ctx);
  }
  const total = numbers.reduce((sum, number) => sum + number, 0);
  return openGuess(state, total, ctx);
}

function closeGuess(state: State): State {
  const banners = layBanners(state.guesses);
  if (banners.length === 0) return openReveal(state);
  return { ...state, banners, step: `question-${state.question}-bet`, phase: 'bet' };
}

const mayStake = ({ doubleOrNothing, question, questions }: State) =>
  doubleOrNothing && question === questions;

const total = (bets: readonly Stake[]) => bets.reduce((sum, { gold }) => sum + gold, 0);

function gainFor(state: State, winner: number | null, seat: string): Gain {
  const { bets, banners, forger } = state;
  const { on, stake } = bets[seat] ?? { on: [], stake: null };
  // With no right banner, every bet is wrong.
  const right = winner === null ? undefined : banners[winner];
  const odds = right?.odds ?? 0;
  const seats = right?.seats ?? [];
  const others = Object.entries(bets).flatMap(([each, bet]) => (each === forger ? [] : bet.on));
  const wrong = others.filter(({ banner }) => banner !== winner);
  return {
    bets: on.reduce((sum, bet) => sum + (bet.banner === winner ? bet.gold * odds : -bet.gold), 0),
    // Those who wrote the same guess share it, and what cannot be shared stays.
    pot: seats.includes(seat) ? Math.floor(state.pot / seats.length) : 0,
    forged: seat === forger && total(wrong) * 2 > total(others) ? FORGED : 0,
    staked: stake ? (stake.banner === winner ? stake.gold : -stake.gold) : 0,
  };
}

function openReveal(state: State): State {
  const winner = winningBanner(state.banners, state.answer);
  const gains = Object.fromEntries(state.seats.map((seat) => [seat, gainFor(state, winner, seat)]));
  return {
    ...state,
    step: `question-${state.question}-reveal`,
    phase: 'reveal',
    winner,
    gains,
    pot: state.pot - Object.values(gains).reduce((sum, { pot }) => sum + pot, 0),
    gold: Object.fromEntries(
      state.seats.map((seat) => {
        const { bets, pot, forged, staked } = gains[seat]!;
        return [seat, state.gold[seat]! + bets + pot + forged + staked];
      }),
    ),
  };
}

const finish = (state: State): State => ({ ...state, step: 'over', phase: 'over' });

function moveOn(state: State, ctx: Context): State {
  switch (state.phase) {
    case 'count':
      return closeCount(state, ctx);
    case 'guess':
      return closeGuess(state);
    case 'bet':
      return openReveal(state);
    case 'reveal':
      return state.question >= state.questions ? finish(state) : nextQuestion(state, ctx);
    case 'over':
      return state;
  }
}

/** What each player has handed in during this phase. */
function handedIn({ phase, numbers, guesses, bets }: State): Record<string, unknown> {
  if (phase === 'count') return numbers;
  if (phase === 'guess') return guesses;
  return phase === 'bet' ? bets : {};
}
/** Does not count those who left, whose number or banner may remain. */
const doneIn = (state: State) => state.seats.filter((seat) => Object.hasOwn(handedIn(state), seat));

/** Does not wait for the timer once everyone is done. */
function moveOnIfDone(state: State, ctx: Context): State {
  const waiting = state.phase === 'count' || state.phase === 'guess' || state.phase === 'bet';
  return waiting && doneIn(state).length === state.seats.length ? moveOn(state, ctx) : state;
}

function without<Value>(record: Record<string, Value>, seat: string): Record<string, Value> {
  return Object.fromEntries(Object.entries(record).filter(([each]) => each !== seat));
}

function removePlayer(state: State, seat: string, ctx: Context): State {
  const seats = state.seats.filter((each) => each !== seat);
  const left: State = {
    ...state,
    seats,
    forgers: state.forgers.filter((each) => each !== seat),
    forger: state.forger === seat ? null : state.forger,
    guesses: without(state.guesses, seat),
    // The banner itself stays, or the bets on the others would move.
    banners: state.banners.map((banner) => ({
      ...banner,
      seats: banner.seats.filter((each) => each !== seat),
    })),
    bets: without(state.bets, seat),
    gains: without(state.gains, seat),
    gold: without(state.gold, seat),
  };
  return seats.length < FEWEST ? finish(left) : moveOnIfDone(left, ctx);
}

function betIsAllowed(state: State, seat: string, { on, stake }: Bet): boolean {
  const all = stake ? [...on, stake] : on;
  return (
    all.every(({ banner }) => banner < state.banners.length) &&
    total(on) <= MOST_BET &&
    total(all) <= state.gold[seat]! &&
    (!stake || mayStake(state))
  );
}

// --- What everyone sees ---

function noteFor({ withForger, forger, range }: State, seat: string | null): Note | null {
  if (!withForger || seat === null) return null;
  return seat === forger && range ? { forger: true, ...range } : { forger: false };
}

function cuesFor(state: State): Cue[] {
  const { step, phase, kind, answer } = state;
  const effect = { reveal: 'reveal', over: 'celebrate' }[phase as string] ?? 'phase';
  const cues: Cue[] = [{ id: step, kind: 'effect', name: effect }];
  const say = (text: string) => cues.push({ id: `${step}-line`, kind: 'narration', text });
  if (phase === 'count') say(`A question about yourselves. ${textOf(state)}`);
  if (phase === 'guess') {
    say(kind === 'table' ? 'What do all your answers add up to?' : textOf(state));
  }
  if (phase === 'bet') {
    say(
      mayStake(state)
        ? 'Place your bets! On this last question, you may double your gold, or lose it.'
        : 'Place your bets!',
    );
  }
  if (phase === 'reveal') say(`The answer is ${inWords(answer, isYear(state))}.`);
  return cues;
}

const Stake = z.object({
  banner: z.int().min(0).max(20),
  gold: z.int().min(1).max(HIGHEST_GUESS),
});

export default defineGame({
  manifest: {
    id: 'kings-ransom',
    name: 'The King’s Ransom',
    version: '1.0.0',
    sdk: '^0.1.0',
    players: { min: 4, max: 8 },
    display: 'optional',
    theme: 'treasury',
    summary: 'Nobody knows the answer. Bet your gold on whoever sounds the most certain.',
    minutes: 20,
  },

  config: z.object({
    questions: z.int().min(3).max(15).default(7),
    betSeconds: z.int().min(20).max(300).default(60).meta({ title: 'Seconds to bet' }),
    doubleOrNothing: z.boolean().default(true).meta({
      title: 'Double or nothing',
      description: 'On the last question, players may also stake the rest of their gold.',
    }),
    forger: z
      .boolean()
      .default(false)
      .meta({
        title: 'The Forger',
        description: `On each question, one player secretly gets a hint, and earns gold if the others bet wrong. For ${FORGER_FROM} or more players.`,
      }),
  }),

  moves: {
    number: z.int().min(0).max(HIGHEST_GUESS),
    guess: z.int().min(0).max(HIGHEST_GUESS),
    bet: z.object({
      /** Empty for a player who bets nothing. */
      on: z.array(Stake).max(MOST_BANNERS),
      stake: Stake.nullable(),
    }),
  },

  setupProblem: ({ forger }, players) =>
    forger && players < FORGER_FROM ? `The Forger needs at least ${FORGER_FROM} players.` : null,

  setup(ctx, config, players, memory): State {
    const seats = players.map(({ seat }) => seat);
    return nextQuestion(
      {
        step: '',
        phase: 'count',
        question: 0,
        questions: config.questions,
        betMs: config.betSeconds * 1000,
        doubleOrNothing: config.doubleOrNothing,
        withForger: config.forger,
        seats,
        used: recall(memory),
        kind: 'table',
        item: 0,
        numbers: {},
        answer: 0,
        forgers: ctx.random.shuffle(seats),
        forger: null,
        range: null,
        guesses: {},
        pot: 0,
        banners: [],
        bets: {},
        winner: null,
        gains: {},
        gold: Object.fromEntries(seats.map((seat) => [seat, START])),
      },
      ctx,
    );
  },

  remember: ({ used }) => used,

  reduce(state, event, ctx): State {
    switch (event.type) {
      case 'move': {
        const { seat } = event;
        const { phase } = state;
        switch (event.move) {
          case 'number':
            if (phase !== 'count' || event.data > TABLE[state.item]![1]) return state;
            return moveOnIfDone(
              { ...state, numbers: { ...state.numbers, [seat]: event.data } },
              ctx,
            );
          case 'guess':
            if (phase !== 'guess') return state;
            return moveOnIfDone(
              { ...state, guesses: { ...state.guesses, [seat]: event.data } },
              ctx,
            );
          case 'bet':
            if (phase !== 'bet' || !betIsAllowed(state, seat, event.data)) return state;
            return moveOnIfDone({ ...state, bets: { ...state.bets, [seat]: event.data } }, ctx);
        }
        return state;
      }
      case 'timer':
        return moveOn(state, ctx);
      case 'command':
        return event.command.name === 'removePlayer'
          ? removePlayer(state, event.command.seat, ctx)
          : state;
      default:
        return state;
    }
  },

  timers({ step, phase, betMs }) {
    if (phase === 'over') return [];
    const durationMs = { count: COUNT_MS, guess: GUESS_MS, bet: betMs, reveal: REVEAL_MS }[phase];
    return [{ id: step, durationMs, adjustable: true }];
  },

  view(state, viewer): View {
    const { phase, question, questions, kind, item, seats, banners, bets, gold } = state;
    const seat = viewer.kind === 'player' ? viewer.seat : null;
    const mine = <Value>(record: Record<string, Value>): Value | null =>
      seat === null ? null : (record[seat] ?? null);
    const shared = {
      question,
      questions,
      kind,
      text: textOf(state),
      year: isYear(state),
      pot: state.pot,
      withForger: state.withForger,
      note: phase === 'guess' || phase === 'bet' ? noteFor(state, seat) : null,
      cues: cuesFor(state),
    };
    const progress = { done: doneIn(state).length, total: seats.length };

    switch (phase) {
      case 'count':
        return {
          ...shared,
          ...progress,
          phase,
          most: TABLE[item]![1],
          yours: mine(state.numbers),
        };
      case 'guess':
        return {
          ...shared,
          ...progress,
          phase,
          counted: kind === 'table' ? Object.keys(state.numbers).length : null,
          yours: mine(state.guesses),
        };
      case 'bet':
        return {
          ...shared,
          ...progress,
          phase,
          banners,
          yours: mine(bets),
          gold: mine(gold) ?? 0,
          mayStake: mayStake(state),
        };
      case 'reveal':
        return {
          ...shared,
          phase,
          answer: state.answer,
          source: kind === 'fact' ? FACTS[item]![2] : null,
          banners: banners.map((banner, i) => ({
            ...banner,
            backers: seats.filter((each) => {
              const bet = bets[each];
              return bet && [...bet.on, bet.stake].some((each) => each?.banner === i);
            }),
          })),
          winner: state.winner,
          forger: state.forger,
          rows: seats
            .map((each) => ({ seat: each, gold: gold[each]!, gain: state.gains[each]! }))
            .sort((a, b) => b.gold - a.gold),
        };
      case 'over':
        return {
          ...shared,
          phase,
          scores: seats
            .map((each) => ({ seat: each, gold: gold[each]! }))
            .sort((a, b) => b.gold - a.gold),
        };
    }
  },

  result(state) {
    if (state.phase !== 'over') return null;
    const gold = state.seats.map((seat) => state.gold[seat]!);
    // First place stays empty if nobody won anything.
    const first = Math.max(0, ...gold) > 0 ? 1 : 2;
    return {
      kind: 'ranked',
      ranks: state.seats.map((seat, i) => ({
        seat,
        rank: first + gold.filter((other) => other > gold[i]!).length,
      })),
    };
  },
});
