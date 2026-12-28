// One player draws a secret word, live, while the others race to guess it.
import { defineGame, z, type Context, type Cue } from '@kingdom-party/sdk';
import { InkSchema, linesFrom, type Line } from './drawing.ts';
import { isRight } from './guesses.ts';
import { WORDS } from './words.ts';

type Phase = 'choose' | 'draw' | 'reveal' | 'over';
interface Guess {
  seat: string;
  text: string;
}

interface State {
  step: string;
  phase: Phase;
  turn: number;
  /** Artists still to come, in order. */
  turns: string[];
  drawMs: number;
  seats: string[];
  away: string[];
  artist: string;
  /** Positions in the word list that have not been offered yet, shuffled. */
  deck: number[];
  choices: number[];
  card: number | null;
  /** The latest wrong guesses, oldest first. */
  guesses: Guess[];
  /** Who guessed the word, in order. */
  solved: string[];
  /** Filled in once the drawing is over. */
  drawing: Line[];
  gains: Record<string, number>;
  scores: Record<string, number>;
}
type Points = { seat: string; points: number }[];

export type View = { turn: number; turnsLeft: number; artist: string; cues: Cue[] } & (
  | { phase: 'choose'; choices: string[] | null }
  | {
      phase: 'draw';
      /** For the artist, and for those who guessed it. */
      word: string | null;
      /** The number of letters in each part of it. */
      lengths: number[];
      guesses: Guess[];
      solved: string[];
      guessers: number;
    }
  | {
      phase: 'reveal';
      word: string;
      drawing: Line[];
      solved: string[];
      gains: Points;
      scores: Points;
    }
  | { phase: 'over'; scores: Points }
);

const CHOICES = 3;
const CHOOSE_MS = 15_000;
const REVEAL_MS = 12_000;
const GUESSES_SHOWN = 6;
/** For the first to guess it, the second, and everyone after. */
const pointsFor = (place: number) => Math.max(1, 3 - place);

const finish = (state: State): State => ({ ...state, step: 'over', phase: 'over', drawing: [] });

function nextTurn(state: State): State {
  // Somebody who is away cannot draw.
  const at = state.turns.findIndex((seat) => !state.away.includes(seat));
  if (at < 0) return finish(state);
  const turn = state.turn + 1;
  return {
    ...state,
    step: `turn-${turn}-choose`,
    phase: 'choose',
    turn,
    turns: state.turns.slice(at + 1),
    artist: state.turns[at]!,
    choices: state.deck.slice(0, CHOICES),
    deck: state.deck.slice(CHOICES),
    card: null,
    guesses: [],
    solved: [],
    drawing: [],
    gains: {},
  };
}

const startDrawing = (state: State, choice: number): State => ({
  ...state,
  step: `turn-${state.turn}-draw`,
  phase: 'draw',
  card: state.choices[choice]!,
});

function reveal(state: State): State {
  const gains = Object.fromEntries(state.seats.map((seat) => [seat, 0]));
  state.solved.forEach((seat, place) => (gains[seat] = pointsFor(place)));
  if (gains[state.artist] !== undefined) gains[state.artist] = state.solved.length;
  return {
    ...state,
    step: `turn-${state.turn}-reveal`,
    phase: 'reveal',
    gains,
    scores: Object.fromEntries(
      state.seats.map((seat) => [seat, (state.scores[seat] ?? 0) + gains[seat]!]),
    ),
  };
}

const guessers = ({ seats, artist }: State) => seats.filter((seat) => seat !== artist);

/** Ends the drawing once everyone here knows the word. */
function endIfSolved(state: State): State {
  if (state.phase !== 'draw' || state.solved.length === 0) return state;
  const waiting = guessers(state).filter(
    (seat) => !state.solved.includes(seat) && !state.away.includes(seat),
  );
  return waiting.length === 0 ? reveal(state) : state;
}

function guess(state: State, seat: string, text: string): State {
  if (state.phase !== 'draw' || seat === state.artist || state.solved.includes(seat)) return state;
  if (isRight(text, state.card!)) return endIfSolved({ ...state, solved: [...state.solved, seat] });
  return { ...state, guesses: [...state.guesses, { seat, text }].slice(-GUESSES_SHOWN) };
}

function removePlayer(state: State, seat: string): State {
  const others = (each: string) => each !== seat;
  const left = {
    ...state,
    seats: state.seats.filter(others),
    away: state.away.filter(others),
    turns: state.turns.filter(others),
    solved: state.solved.filter(others),
  };
  if (left.seats.length < 3) return finish(left);
  if (seat !== state.artist) return endIfSolved(left);
  if (state.phase === 'choose') return nextTurn(left);
  return state.phase === 'draw' ? reveal(left) : left;
}

const ranked = ({ seats }: State, points: Record<string, number>): Points =>
  seats.map((seat) => ({ seat, points: points[seat] ?? 0 })).sort((a, b) => b.points - a.points);

const EFFECTS: Record<Phase, string> = {
  choose: 'phase',
  draw: 'phase',
  reveal: 'reveal',
  over: 'celebrate',
};

function setTurns(ctx: Context, seats: string[], drawings: number): string[] {
  const order = ctx.random.shuffle(seats);
  return Array.from({ length: drawings }, () => order).flat();
}

export default defineGame({
  manifest: {
    id: 'royal-scribbles',
    version: '1.0.0',
    sdk: '^0.1.0',
    players: { min: 3, max: 10 },
    display: 'optional',
    theme: 'castle-garden',
    summary: 'Draw a secret word while the others race to guess it.',
    minutes: 15,
  },

  config: z.object({
    drawings: z.int().min(1).max(5).default(2).meta({ title: 'Drawings by each player' }),
    drawSeconds: z.int().min(20).max(300).default(80).meta({ title: 'Seconds to draw' }),
  }),

  moves: {
    pick: z
      .int()
      .min(0)
      .max(CHOICES - 1),
    guess: z.string().trim().min(1).max(40),
  },

  stream: {
    data: InkSchema,
    from: ({ phase, artist }: State) => (phase === 'draw' ? [artist] : []),
  },

  setup(ctx, config, players): State {
    const seats = players.map(({ seat }) => seat);
    return nextTurn({
      step: '',
      phase: 'choose',
      turn: 0,
      turns: setTurns(ctx, seats, config.drawings),
      drawMs: config.drawSeconds * 1000,
      seats,
      away: [],
      artist: '',
      deck: ctx.random.shuffle(WORDS.map((_, card) => card)),
      choices: [],
      card: null,
      guesses: [],
      solved: [],
      drawing: [],
      gains: {},
      scores: {},
    });
  },

  reduce(state, event): State {
    if (state.phase === 'over') return state;
    switch (event.type) {
      case 'move':
        if (event.move === 'guess') return guess(state, event.seat, event.data);
        return state.phase === 'choose' && event.seat === state.artist
          ? startDrawing(state, event.data)
          : state;
      case 'stream':
        return state.phase === 'reveal' && event.step === `turn-${state.turn}-draw`
          ? { ...state, drawing: linesFrom(event.chunks.map(({ data }) => data)) }
          : state;
      case 'timer':
        if (state.phase === 'choose') return startDrawing(state, 0);
        return state.phase === 'draw' ? reveal(state) : nextTurn(state);
      case 'playerAway':
        return endIfSolved({ ...state, away: [...new Set([...state.away, event.seat])] });
      case 'playerBack':
        return { ...state, away: state.away.filter((seat) => seat !== event.seat) };
      case 'command':
        return event.command.name === 'removePlayer'
          ? removePlayer(state, event.command.seat)
          : state;
    }
  },

  timers({ phase, step, drawMs }) {
    if (phase === 'over') return [];
    const durationMs = { choose: CHOOSE_MS, draw: drawMs, reveal: REVEAL_MS }[phase];
    return [{ id: step, durationMs, adjustable: true }];
  },

  view(state, viewer): View {
    const { phase, turn, turns, artist, solved } = state;
    const seat = viewer.kind === 'player' ? viewer.seat : null;
    const shared = {
      turn,
      turnsLeft: turns.length,
      artist,
      cues: [
        { id: state.step, kind: 'effect', name: EFFECTS[phase] },
        ...(phase === 'draw' && solved.length > 0
          ? [
              {
                id: `${state.step}-solved-${solved.length}`,
                kind: 'sound' as const,
                name: 'success',
              },
            ]
          : []),
      ] satisfies Cue[],
    };
    const word = state.card === null ? '' : WORDS[state.card]![0]!;
    switch (phase) {
      case 'choose':
        return {
          ...shared,
          phase,
          choices: seat === artist ? state.choices.map((card) => WORDS[card]![0]!) : null,
        };
      case 'draw':
        return {
          ...shared,
          phase,
          word: seat !== null && (seat === artist || solved.includes(seat)) ? word : null,
          lengths: word.split(' ').map(({ length }) => length),
          guesses: state.guesses,
          solved,
          guessers: guessers(state).length,
        };
      case 'reveal':
        return {
          ...shared,
          phase,
          word,
          drawing: state.drawing,
          solved,
          gains: ranked(state, state.gains),
          scores: ranked(state, state.scores),
        };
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
