// Players invent meanings for an obscure word, then look for the real one among them.
import { defineGame, z, type Context, type Cue } from '@kingdom-party/sdk';
import { MAX_LENGTH, POINTS } from './constants.ts';
import { isTruth, sameIdea, tidy } from './meanings.ts';
import { WORDS, type Kind } from './words.ts';

/** One answer to choose from. */
interface Option {
  text: string;
  source: 'truth' | 'player' | 'filler';
  /** Its writers. For the truth, those who knew it. */
  authors: string[];
  /** For a filler, the word it really belongs to. */
  meaningOf: string | null;
}

export type Phase = 'write' | 'vote' | 'fake' | 'truth' | 'scores' | 'over';

interface State {
  step: string;
  phase: Phase;
  round: number;
  rounds: number;
  writeMs: number;
  voteMs: number;
  /** The voice reads the answers, and screens show only their numbers. */
  readAloud: boolean;
  seats: string[];
  /** Positions in the word list that have not been used yet, shuffled. */
  deck: number[];
  /** The word of this round. */
  card: number;
  tales: Record<string, string>;
  options: Option[];
  votes: Record<string, number>;
  /** The fakes that fooled someone and are still to be shown. The first is on show. */
  fakes: number[];
  /** Points won in this round, and in all. */
  gains: Record<string, number>;
  scores: Record<string, number>;
}

/** An answer once everything about it may be known. */
export interface Answer {
  /** What it was called while voting, if the answers were read aloud. */
  number: number | null;
  text: string;
  authors: string[];
  meaningOf: string | null;
  voters: string[];
}
type Points = { seat: string; points: number }[];

export type View = {
  word: string;
  kind: Kind;
  round: number;
  rounds: number;
  readAloud: boolean;
  cues: Cue[];
} & (
  | { phase: 'write'; written: number; total: number; yours: string | null }
  | {
      phase: 'vote';
      /** The answers, or only "Answer 1" and so on if they are read aloud. */
      options: string[];
      voted: number;
      total: number;
      /** The option this player wrote, which they cannot choose. */
      yours: number | null;
      /** Whether this player wrote the real meaning. */
      knew: boolean;
      yourVote: number | null;
    }
  | { phase: 'fake'; answer: Answer }
  | { phase: 'truth'; answer: Answer; fakes: Answer[]; gains: Points }
  | { phase: 'scores'; scores: Points }
  | { phase: 'over'; scores: Points }
);

const FAKE_MS = 7_000;
const TRUTH_MS = 15_000;
const SCORES_MS = 8_000;

// --- Moving through a round ---

function startRound(state: State): State {
  const [card = 0, ...deck] = state.deck;
  const round = state.round + 1;
  return {
    ...state,
    step: `round-${round}-write`,
    phase: 'write',
    round,
    card,
    deck,
    tales: {},
    options: [],
    votes: {},
    fakes: [],
    gains: {},
  };
}

/** Lays out the answers: the truth, the players' own, and fillers up to a fixed number. */
function openVote(state: State, ctx: Context): State {
  const entry = WORDS[state.card]!;
  const truth: Option = {
    text: tidy(entry.meaning),
    source: 'truth',
    authors: [],
    meaningOf: null,
  };
  const options = [truth];
  for (const seat of state.seats) {
    const text = state.tales[seat];
    if (text === undefined) continue;
    const same = isTruth(text, entry)
      ? truth
      : options.find((option) => sameIdea(option.text, text));
    if (same) same.authors.push(seat);
    else options.push({ text, source: 'player', authors: [seat], meaningOf: null });
  }

  // One more than there are players, always. Otherwise a missing answer would tell
  // everyone that two were alike, or that somebody knew the word.
  let { deck } = state;
  while (options.length < state.seats.length + 1 && deck.length > 0) {
    const fits = (card: number) =>
      !options.some((option) => sameIdea(option.text, WORDS[card]!.meaning));
    const card =
      deck.find((each) => WORDS[each]!.kind === entry.kind && fits(each)) ??
      deck.find(fits) ??
      deck[0]!;
    deck = deck.filter((each) => each !== card);
    const { word, meaning } = WORDS[card]!;
    options.push({ text: tidy(meaning), source: 'filler', authors: [], meaningOf: word });
  }
  return {
    ...state,
    step: `round-${state.round}-vote`,
    phase: 'vote',
    deck,
    options: ctx.random.shuffle(options),
  };
}

const votersFor = ({ votes }: State, id: number) =>
  Object.keys(votes)
    .filter((seat) => votes[seat] === id)
    .sort();

function closeVote(state: State): State {
  const gains = Object.fromEntries(state.seats.map((seat) => [seat, 0]));
  const give = (seat: string, points: number) => {
    // Somebody who wrote an answer may have left since.
    if (gains[seat] !== undefined) gains[seat] += points;
  };
  state.options.forEach(({ source, authors }, id) => {
    const voters = votersFor(state, id);
    if (source === 'truth') {
      for (const seat of voters) give(seat, POINTS.found);
      for (const seat of authors) give(seat, POINTS.knew);
    } else {
      for (const seat of authors) give(seat, voters.length * POINTS.fooled);
    }
  });
  const fooled = (id: number) => votersFor(state, id).length;
  const fakes = state.options
    .map((_, id) => id)
    .filter((id) => state.options[id]!.source !== 'truth' && fooled(id) > 0)
    .sort((a, b) => fooled(a) - fooled(b));
  const scores = Object.fromEntries(
    state.seats.map((seat) => [seat, (state.scores[seat] ?? 0) + gains[seat]!]),
  );
  return showNext({ ...state, fakes, gains, scores }, 1);
}

/** The next fake, or the truth once there are none left. */
function showNext(state: State, number: number): State {
  return state.fakes.length > 0
    ? { ...state, step: `round-${state.round}-fake-${number}`, phase: 'fake' }
    : { ...state, step: `round-${state.round}-truth`, phase: 'truth' };
}

const finish = (state: State): State => ({ ...state, step: 'over', phase: 'over' });

function afterTimer(state: State, ctx: Context): State {
  switch (state.phase) {
    case 'write':
      return openVote(state, ctx);
    case 'vote':
      return closeVote(state);
    case 'fake':
      return showNext(
        { ...state, fakes: state.fakes.slice(1) },
        Number(state.step.split('-').at(-1)) + 1,
      );
    case 'truth':
      if (state.round >= state.rounds) return finish(state);
      return { ...state, step: `round-${state.round}-scores`, phase: 'scores' };
    case 'scores':
      return startRound(state);
    case 'over':
      return state;
  }
}

/** Does not wait for a timer once everyone has answered. */
function moveOnIfDone(state: State, ctx: Context): State {
  const everyone = (answers: Record<string, unknown>) =>
    state.seats.every((seat) => answers[seat] !== undefined);
  if (state.phase === 'write' && everyone(state.tales)) return openVote(state, ctx);
  if (state.phase === 'vote' && everyone(state.votes)) return closeVote(state);
  return state;
}

function without<Value>(record: Record<string, Value>, seat: string): Record<string, Value> {
  return Object.fromEntries(Object.entries(record).filter(([each]) => each !== seat));
}

function removePlayer(state: State, seat: string, ctx: Context): State {
  const left = {
    ...state,
    seats: state.seats.filter((each) => each !== seat),
    scores: without(state.scores, seat),
    gains: without(state.gains, seat),
    // What has been shown or voted on already stays as it was.
    ...(state.phase === 'write' && { tales: without(state.tales, seat) }),
    ...(state.phase === 'vote' && { votes: without(state.votes, seat) }),
  };
  return left.seats.length < 2 ? finish(left) : moveOnIfDone(left, ctx);
}

// --- What everyone sees ---

const answerOf = (state: State, id: number): Answer => {
  const { text, authors, meaningOf } = state.options[id]!;
  const number = state.readAloud ? id + 1 : null;
  return { number, text, authors, meaningOf, voters: votersFor(state, id) };
};

const ranked = ({ seats }: State, points: Record<string, number>): Points =>
  seats.map((seat) => ({ seat, points: points[seat] ?? 0 })).sort((a, b) => b.points - a.points);

/** What the voice says in this step. */
function linesFor(state: State): string[] {
  if (!state.readAloud) return [];
  const { word, kind } = WORDS[state.card]!;
  const { options } = state;
  switch (state.phase) {
    case 'write':
      return [`The word is ${word}. It is ${kind === 'adjective' ? 'an' : 'a'} ${kind}.`];
    case 'vote':
      return [
        `What does ${word} really mean?`,
        ...options.map(({ text }, id) => `Answer ${id + 1}: ${text}.`),
      ];
    case 'fake':
      return [`Answer ${state.fakes[0]! + 1} is a tall tale!`];
    case 'truth': {
      const id = options.findIndex(({ source }) => source === 'truth');
      return [`The real meaning is answer ${id + 1}: ${options[id]!.text}.`];
    }
    default:
      return [];
  }
}

/** Roughly how long the voice needs. */
const readingMs = (lines: string[]) =>
  lines.reduce((total, line) => total + 1000 + line.length * 75, 0);

const EFFECTS: Record<Phase, string> = {
  write: 'phase',
  vote: 'phase',
  fake: 'reveal',
  truth: 'reveal',
  scores: 'phase',
  over: 'celebrate',
};

const seconds = (usual: number, title: string) =>
  z.int().min(15).max(300).default(usual).meta({ title });

export default defineGame({
  manifest: {
    id: 'tall-tales',
    version: '1.1.0',
    sdk: '^0.1.0',
    players: { min: 3, max: 10 },
    display: 'optional',
    theme: 'tavern',
    summary: 'Invent a meaning for a strange word, then spot the real one.',
    minutes: 15,
  },

  config: z.object({
    rounds: z.int().min(1).max(10).default(5),
    writeSeconds: seconds(90, 'Seconds to write'),
    voteSeconds: seconds(45, 'Seconds to vote'),
    readAloud: z.boolean().default(false).meta({
      title: 'Read the answers aloud',
      description:
        'The app’s voice reads them and screens show only numbers, so that spelling gives nobody away.',
    }),
  }),

  moves: {
    write: z.string().trim().min(1).max(MAX_LENGTH),
    vote: z.int().min(0),
  },

  setup(ctx, config, players): State {
    const seats = players.map(({ seat }) => seat);
    return startRound({
      step: '',
      phase: 'write',
      round: 0,
      rounds: config.rounds,
      writeMs: config.writeSeconds * 1000,
      voteMs: config.voteSeconds * 1000,
      readAloud: config.readAloud,
      seats,
      deck: ctx.random.shuffle(WORDS.map((_, card) => card)),
      card: 0,
      tales: {},
      options: [],
      votes: {},
      fakes: [],
      gains: {},
      scores: Object.fromEntries(seats.map((seat) => [seat, 0])),
    });
  },

  reduce(state, event, ctx): State {
    switch (event.type) {
      case 'move': {
        const { seat } = event;
        if (event.move === 'write') {
          if (state.phase !== 'write') return state;
          const tales = { ...state.tales, [seat]: tidy(event.data) };
          return moveOnIfDone({ ...state, tales }, ctx);
        }
        const option = state.options[event.data];
        if (state.phase !== 'vote' || !option) return state;
        // Whoever knew the word may still choose the truth.
        if (option.source !== 'truth' && option.authors.includes(seat)) return state;
        return moveOnIfDone({ ...state, votes: { ...state.votes, [seat]: event.data } }, ctx);
      }
      case 'timer':
        return afterTimer(state, ctx);
      case 'command':
        return event.command.name === 'removePlayer'
          ? removePlayer(state, event.command.seat, ctx)
          : state;
      default:
        return state;
    }
  },

  timers(state) {
    const { step, phase, writeMs, voteMs } = state;
    if (phase === 'over') return [];
    const durationMs = {
      write: writeMs,
      vote: voteMs + readingMs(linesFor(state)),
      fake: FAKE_MS,
      truth: TRUTH_MS,
      scores: SCORES_MS,
    }[phase];
    return [{ id: step, durationMs, adjustable: true }];
  },

  view(state, viewer): View {
    const { phase, round, rounds, options, seats } = state;
    const { word, kind } = WORDS[state.card]!;
    const cues: Cue[] = [
      { id: state.step, kind: 'effect', name: EFFECTS[phase] },
      ...linesFor(state).map((text, i): Cue => ({
        id: `${state.step}-line-${i}`,
        kind: 'narration',
        text,
      })),
    ];
    const { readAloud } = state;
    const shared = { word, kind, round, rounds, readAloud, cues };
    const seat = viewer.kind === 'player' ? viewer.seat : null;
    const count = (answers: Record<string, unknown>) =>
      seats.filter((each) => answers[each] !== undefined).length;

    switch (phase) {
      case 'write':
        return {
          ...shared,
          phase,
          written: count(state.tales),
          total: seats.length,
          yours: (seat && state.tales[seat]) ?? null,
        };
      case 'vote': {
        const mine = options.findIndex(({ authors }) => seat !== null && authors.includes(seat));
        const knew = options[mine]?.source === 'truth';
        return {
          ...shared,
          phase,
          options: options.map(({ text }, id) => (readAloud ? `Answer ${id + 1}` : text)),
          voted: count(state.votes),
          total: seats.length,
          yours: mine < 0 || knew ? null : mine,
          knew,
          yourVote: seat === null ? null : (state.votes[seat] ?? null),
        };
      }
      case 'fake':
        return { ...shared, phase, answer: answerOf(state, state.fakes[0]!) };
      case 'truth': {
        const truth = options.findIndex(({ source }) => source === 'truth');
        return {
          ...shared,
          phase,
          answer: answerOf(state, truth),
          fakes: options.flatMap((_, id) => (id === truth ? [] : [answerOf(state, id)])),
          gains: ranked(state, state.gains),
        };
      }
      case 'scores':
      case 'over':
        return { ...shared, phase, scores: ranked(state, state.scores) };
    }
  },

  result(state) {
    if (state.phase !== 'over') return null;
    const points = state.seats.map((seat) => state.scores[seat] ?? 0);
    // First place stays empty if nobody scored.
    const first = Math.max(0, ...points) > 0 ? 1 : 2;
    return {
      kind: 'ranked',
      ranks: state.seats.map((seat, i) => ({
        seat,
        rank: first + points.filter((other) => other > points[i]!).length,
      })),
    };
  },
});
