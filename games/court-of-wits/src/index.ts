// Two players answer the same prompt, each as a different character. The others pick the
// better answer and guess who was speaking. Being liked pays best when they can tell.
import { defineGame, z, type Context, type Cue } from '@kingdom-party/sdk';
import { MAX_LENGTH, POINTS } from './constants.ts';
import { PROMPTS } from './prompts.ts';
import { ROLES, avoidFor, saysRole } from './roles.ts';

interface Side {
  seat: string;
  /** A position in the list of roles. */
  role: number;
  text: string | null;
  /** The latest try contained the name of the role. */
  refused: boolean;
}
interface Duel {
  /** A position in the list of prompts. */
  prompt: number;
  sides: Side[];
  /** The roles that judges choose from. Empty until the duel opens. */
  choices: number[];
}
interface Verdict {
  favorite: number | null;
  /** For each side, a position in the choices. */
  matches: (number | null)[];
}
const NO_VERDICT: Verdict = { favorite: null, matches: [null, null] };

export type Phase = 'write' | 'judge' | 'reveal' | 'scores' | 'over';

interface State {
  step: string;
  phase: Phase;
  round: number;
  rounds: number;
  writeMs: number;
  judgeMs: number;
  /** The voice reads the answers, and screens show only their numbers. */
  readAloud: boolean;
  seats: string[];
  /** Prompts that have not been used yet, shuffled. */
  prompts: number[];
  /** Every role, those used longest ago first. */
  roles: number[];
  /** The roles each player has had. */
  had: Record<string, number[]>;
  duels: Duel[];
  /** The duel being judged or revealed. */
  duel: number;
  verdicts: Record<string, Verdict>;
  /** Points won in this duel, and in all. */
  gains: Record<string, number>;
  scores: Record<string, number>;
}

/** One of a player's own prompts. */
export interface Task {
  prompt: string;
  role: string;
  hint: string;
  /** The word their answer may not contain. */
  avoid: string;
  answer: string | null;
  refused: boolean;
}
/** An answer once everything about it may be known. */
export interface Unmasked {
  text: string | null;
  seat: string;
  role: string;
  votes: { seat: string; knew: boolean }[];
  /** The judges who recognized the role. */
  knownTo: string[];
  points: number;
}
type Points = { seat: string; points: number }[];

export type View = {
  round: number;
  rounds: number;
  /** Whether this round counts double. */
  double: boolean;
  readAloud: boolean;
  cues: Cue[];
} & (
  | { phase: 'write'; done: number; total: number; yours: Task[] | null }
  | {
      phase: 'judge';
      duel: number;
      duels: number;
      prompt: string;
      /** The answers, or "Answer 1" and "Answer 2" if they are read aloud. Null if missing. */
      answers: (string | null)[];
      choices: string[];
      judged: number;
      judges: number;
      /** Whether this player is a judge, and what they have chosen. */
      judging: boolean;
      favorite: number | null;
      matches: (number | null)[];
      /** The answer this player wrote. */
      yours: { side: number; role: string } | null;
    }
  | {
      phase: 'reveal';
      duel: number;
      duels: number;
      prompt: string;
      sides: Unmasked[];
      gains: Points;
    }
  | { phase: 'scores'; scores: Points }
  | { phase: 'over'; scores: Points }
);

const REVEAL_MS = 18_000;
const SCORES_MS = 8_000;
const FEWEST = 3;

// --- Moving through a round ---

/** Everyone in a ring, with a duel between each two neighbors. */
function startRound(state: State, ctx: Context): State {
  const round = state.round + 1;
  const ring = ctx.random.shuffle(state.seats);
  let { roles } = state;
  const had = { ...state.had };
  const deal = (seat: string): Side => {
    const before = had[seat] ?? [];
    const role = roles.find((each) => !before.includes(each)) ?? roles[0]!;
    roles = [...roles.filter((each) => each !== role), role];
    had[seat] = [...before, role];
    return { seat, role, text: null, refused: false };
  };
  const duels = ring.map((seat, i) => ({
    prompt: state.prompts[i]!,
    sides: ctx.random.shuffle([deal(seat), deal(ring[(i + 1) % ring.length]!)]),
    choices: [],
  }));
  return {
    ...state,
    step: `round-${round}-write`,
    phase: 'write',
    round,
    prompts: state.prompts.slice(ring.length),
    roles,
    had,
    duels: ctx.random.shuffle(duels),
    duel: 0,
    verdicts: {},
    gains: {},
  };
}

/** Ends the writing. A duel that nobody answered is left out. */
function closeWriting(state: State, ctx: Context): State {
  const duels = state.duels.filter(({ sides }) => sides.some(({ text }) => text !== null));
  return openDuel({ ...state, duels }, 0, ctx);
}

function openDuel(state: State, duel: number, ctx: Context): State {
  const current = state.duels[duel];
  if (!current) return endRound(state);
  // A role that was revealed earlier in this round would be an obvious decoy.
  const known = state.duels.slice(0, duel + 1).flatMap(({ sides }) => sides.map((s) => s.role));
  const decoys = ctx.random.shuffle(state.roles.filter((role) => !known.includes(role)));
  const choices = ctx.random.shuffle([
    ...current.sides.map(({ role }) => role),
    ...decoys.slice(0, 2),
  ]);
  return {
    ...state,
    step: `round-${state.round}-duel-${duel + 1}-judge`,
    phase: 'judge',
    duel,
    duels: state.duels.map((each, i) => (i === duel ? { ...each, choices } : each)),
    verdicts: {},
    gains: {},
  };
}

const endRound = (state: State): State =>
  state.round >= state.rounds
    ? finish(state)
    : { ...state, step: `round-${state.round}-scores`, phase: 'scores' };

const finish = (state: State): State => ({ ...state, step: 'over', phase: 'over' });

// --- Judging ---

const currentDuel = (state: State): Duel => state.duels[state.duel]!;
const isContest = ({ sides }: Duel) => sides.every(({ text }) => text !== null);
const judgesOf = (state: State) =>
  state.seats.filter((seat) => currentDuel(state).sides.every((side) => side.seat !== seat));
const verdictOf = (state: State, seat: string) => state.verdicts[seat] ?? NO_VERDICT;

function hasJudged(state: State, seat: string): boolean {
  const duel = currentDuel(state);
  const { favorite, matches } = verdictOf(state, seat);
  return (
    (favorite !== null || !isContest(duel)) &&
    duel.sides.every(({ text }, side) => text === null || matches[side] !== null)
  );
}
const isDouble = ({ round, rounds }: State) => rounds > 1 && round === rounds;

/** What an answer earned, and from whom. */
function unmask(state: State, side: number): Unmasked {
  const duel = currentDuel(state);
  const { seat, role, text } = duel.sides[side]!;
  const judges = judgesOf(state);
  const knownTo = judges.filter((judge) => {
    const match = verdictOf(state, judge).matches[side] ?? null;
    return match !== null && duel.choices[match] === role;
  });
  const votes = judges
    .filter((judge) => verdictOf(state, judge).favorite === side)
    .map((judge) => ({ seat: judge, knew: knownTo.includes(judge) }));
  const points = isContest(duel)
    ? votes.reduce((sum, { knew }) => sum + (knew ? POINTS.inCharacter : POINTS.favorite), 0)
    : knownTo.length * POINTS.unopposed;
  return {
    text,
    seat,
    role: ROLES[role]!.name,
    votes,
    knownTo,
    points: points * (isDouble(state) ? 2 : 1),
  };
}

function closeDuel(state: State): State {
  const gains = Object.fromEntries(state.seats.map((seat) => [seat, 0]));
  const give = (seat: string, points: number) => {
    // Somebody who wrote an answer may have left since.
    if (gains[seat] !== undefined) gains[seat] += points;
  };
  currentDuel(state).sides.forEach((_, side) => {
    const { seat, points, knownTo } = unmask(state, side);
    give(seat, points);
    for (const judge of knownTo) give(judge, POINTS.match * (isDouble(state) ? 2 : 1));
  });
  return {
    ...state,
    step: `round-${state.round}-duel-${state.duel + 1}-reveal`,
    phase: 'reveal',
    gains,
    scores: Object.fromEntries(
      state.seats.map((seat) => [seat, (state.scores[seat] ?? 0) + gains[seat]!]),
    ),
  };
}

function afterTimer(state: State, ctx: Context): State {
  switch (state.phase) {
    case 'write':
      return closeWriting(state, ctx);
    case 'judge':
      return closeDuel(state);
    case 'reveal':
      return openDuel(state, state.duel + 1, ctx);
    case 'scores':
      return startRound(state, ctx);
    case 'over':
      return state;
  }
}

// --- Moves ---

/** Where a player's own answers are, always in the same order. */
const tasksOf = ({ duels }: State, seat: string): [duel: number, side: number][] =>
  duels.flatMap(({ sides }, duel) =>
    sides.flatMap((side, i): [number, number][] => (side.seat === seat ? [[duel, i]] : [])),
  );
const sideAt = (state: State, [duel, side]: [number, number]) => state.duels[duel]!.sides[side]!;
const hasWritten = (state: State, seat: string) =>
  tasksOf(state, seat).every((task) => sideAt(state, task).text !== null);

function changeSides(state: State, change: (side: Side, duel: number) => Side): State {
  const duels = state.duels.map((duel, i) => ({
    ...duel,
    sides: duel.sides.map((side) => change(side, i)),
  }));
  return { ...state, duels };
}

function write(state: State, seat: string, slot: number, text: string): State {
  const task = tasksOf(state, seat)[slot];
  if (state.phase !== 'write' || !task) return state;
  return changeSides(state, (side, duel) => {
    if (duel !== task[0] || side.seat !== seat) return side;
    if (saysRole(text, ROLES[side.role]!)) return { ...side, refused: true };
    return { ...side, text: text.replace(/\s+/g, ' '), refused: false };
  });
}

function judge(state: State, seat: string, change: (verdict: Verdict) => Verdict): State {
  if (state.phase !== 'judge' || !judgesOf(state).includes(seat)) return state;
  return {
    ...state,
    verdicts: { ...state.verdicts, [seat]: change(verdictOf(state, seat)) },
  };
}

/** Does not wait for a timer once everyone has acted. */
function moveOnIfDone(state: State, ctx: Context): State {
  if (state.phase === 'write' && state.seats.every((seat) => hasWritten(state, seat))) {
    return closeWriting(state, ctx);
  }
  if (state.phase === 'judge' && judgesOf(state).every((seat) => hasJudged(state, seat))) {
    return closeDuel(state);
  }
  return state;
}

function without<Value>(record: Record<string, Value>, seat: string): Record<string, Value> {
  return Object.fromEntries(Object.entries(record).filter(([each]) => each !== seat));
}

function removePlayer(state: State, seat: string, ctx: Context): State {
  const left = {
    // Answers that are out already stay as they are.
    ...(state.phase === 'write'
      ? changeSides(state, (side) => (side.seat === seat ? { ...side, text: null } : side))
      : state),
    seats: state.seats.filter((each) => each !== seat),
    scores: without(state.scores, seat),
    gains: without(state.gains, seat),
  };
  return left.seats.length < FEWEST ? finish(left) : moveOnIfDone(left, ctx);
}

// --- What everyone sees ---

const ranked = ({ seats }: State, points: Record<string, number>): Points =>
  seats.map((seat) => ({ seat, points: points[seat] ?? 0 })).sort((a, b) => b.points - a.points);

/** What the voice says in this step. */
function linesFor(state: State): string[] {
  if (!state.readAloud) return [];
  if (state.phase === 'write') {
    return ['The court is in session! Take up your phones, and answer in character.'];
  }
  if (state.phase !== 'judge' && state.phase !== 'reveal') return [];
  const { prompt, sides } = currentDuel(state);
  const heard = sides.flatMap((side, i) => (side.text === null ? [] : [{ ...side, i }]));
  return state.phase === 'judge'
    ? [PROMPTS[prompt]!, ...heard.map(({ text, i }) => `Answer ${i + 1}: ${text}`)]
    : heard.map(({ role, i }) => `Answer ${i + 1} was the ${ROLES[role]!.name}.`);
}

/** Roughly how long the voice needs. */
const readingMs = (lines: string[]) =>
  lines.reduce((total, line) => total + 1000 + line.length * 75, 0);

const EFFECTS: Record<Phase, string> = {
  write: 'phase',
  judge: 'phase',
  reveal: 'reveal',
  scores: 'phase',
  over: 'celebrate',
};

const seconds = (usual: number, title: string) =>
  z.int().min(15).max(300).default(usual).meta({ title });

export default defineGame({
  manifest: {
    id: 'court-of-wits',
    version: '1.0.0',
    sdk: '^0.1.0',
    players: { min: 4, max: 8 },
    display: 'optional',
    theme: 'castle-hall',
    summary: 'Give a witty answer in character. It pays best if they can tell who you are.',
    minutes: 15,
  },

  config: z.object({
    rounds: z.int().min(1).max(3).default(2),
    writeSeconds: seconds(120, 'Seconds to write both answers'),
    judgeSeconds: seconds(45, 'Seconds to judge'),
    readAloud: z.boolean().default(false).meta({
      title: 'Read the answers aloud',
      description:
        'The app’s voice reads them and screens show only numbers, so that spelling gives nobody away.',
    }),
  }),

  moves: {
    write: z.object({
      slot: z.int().min(0).max(1),
      text: z.string().trim().min(1).max(MAX_LENGTH),
    }),
    favorite: z.int().min(0).max(1),
    match: z.object({ side: z.int().min(0).max(1), role: z.int().min(0) }),
  },

  setup(ctx, config, players): State {
    const seats = players.map(({ seat }) => seat);
    return startRound(
      {
        step: '',
        phase: 'write',
        round: 0,
        rounds: config.rounds,
        writeMs: config.writeSeconds * 1000,
        judgeMs: config.judgeSeconds * 1000,
        readAloud: config.readAloud,
        seats,
        prompts: ctx.random.shuffle(PROMPTS.map((_, prompt) => prompt)),
        roles: ctx.random.shuffle(ROLES.map((_, role) => role)),
        had: {},
        duels: [],
        duel: 0,
        verdicts: {},
        gains: {},
        scores: Object.fromEntries(seats.map((seat) => [seat, 0])),
      },
      ctx,
    );
  },

  reduce(state, event, ctx): State {
    switch (event.type) {
      case 'move': {
        const { seat } = event;
        if (event.move === 'write') {
          return moveOnIfDone(write(state, seat, event.data.slot, event.data.text), ctx);
        }
        if (state.phase !== 'judge') return state;
        const duel = currentDuel(state);
        if (event.move === 'favorite') {
          if (!isContest(duel)) return state;
          const favorite = event.data;
          return moveOnIfDone(
            judge(state, seat, (verdict) => ({ ...verdict, favorite })),
            ctx,
          );
        }
        const { side, role } = event.data;
        if (role >= duel.choices.length || duel.sides[side]!.text === null) return state;
        // The two roles differ, so giving one to an answer takes it from the other.
        const place = (match: number | null, i: number) =>
          i === side ? role : match === role ? null : match;
        return moveOnIfDone(
          judge(state, seat, (verdict) => ({ ...verdict, matches: verdict.matches.map(place) })),
          ctx,
        );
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
    const { step, phase, writeMs, judgeMs } = state;
    if (phase === 'over') return [];
    const durationMs = {
      write: writeMs,
      judge: judgeMs + readingMs(linesFor(state)),
      reveal: REVEAL_MS,
      scores: SCORES_MS,
    }[phase];
    return [{ id: step, durationMs, adjustable: true }];
  },

  view(state, viewer): View {
    const { phase, round, rounds, readAloud, seats } = state;
    const cues: Cue[] = [
      { id: state.step, kind: 'effect', name: EFFECTS[phase] },
      ...linesFor(state).map((text, i): Cue => ({
        id: `${state.step}-line-${i}`,
        kind: 'narration',
        text,
      })),
    ];
    const shared = { round, rounds, double: isDouble(state), readAloud, cues };
    const seat = viewer.kind === 'player' ? viewer.seat : null;

    switch (phase) {
      case 'write': {
        const yours = seat
          ? tasksOf(state, seat).map((task): Task => {
              const { role, text, refused } = sideAt(state, task);
              const { name, hint } = ROLES[role]!;
              return {
                prompt: PROMPTS[state.duels[task[0]]!.prompt]!,
                role: name,
                hint,
                avoid: avoidFor(ROLES[role]!),
                answer: text,
                refused,
              };
            })
          : null;
        const done = seats.filter((each) => hasWritten(state, each)).length;
        return { ...shared, phase, done, total: seats.length, yours };
      }
      case 'judge': {
        const { prompt, sides, choices } = currentDuel(state);
        const judges = judgesOf(state);
        const judging = seat !== null && judges.includes(seat);
        const { favorite, matches } = judging ? verdictOf(state, seat) : NO_VERDICT;
        const mine = sides.findIndex((side) => side.seat === seat);
        return {
          ...shared,
          phase,
          duel: state.duel + 1,
          duels: state.duels.length,
          prompt: PROMPTS[prompt]!,
          answers: sides.map(({ text }, i) =>
            readAloud && text !== null ? `Answer ${i + 1}` : text,
          ),
          choices: choices.map((role) => ROLES[role]!.name),
          judged: judges.filter((each) => hasJudged(state, each)).length,
          judges: judges.length,
          judging,
          favorite,
          matches,
          yours: mine < 0 ? null : { side: mine, role: ROLES[sides[mine]!.role]!.name },
        };
      }
      case 'reveal': {
        const { prompt, sides } = currentDuel(state);
        return {
          ...shared,
          phase,
          duel: state.duel + 1,
          duels: state.duels.length,
          prompt: PROMPTS[prompt]!,
          sides: sides.map((_, side) => unmask(state, side)),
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
