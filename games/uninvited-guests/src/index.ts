// Everyone knows where the feast is, except whoever was not invited. Players question each other
// aloud and vote. Each round secretly uses one of four guest lists, so that nobody can be sure
// of anyone, themselves included.
import { defineGame, z, type Context, type Cue } from '@kingdom-party/sdk';
import { POINTS, TWO_INTRUDERS_FROM } from './constants.ts';
import { PAIR_COUNT, PLACES, twinOf, WANDERERS } from './places.ts';
import { DECREES, QUESTIONS } from './talk.ts';

/**
 * The guest list of a round. "lost": somebody was told of a similar but wrong place, and does
 * not know. "fool": besides the intruder, a guest who wants to be thrown out.
 */
export type Kind = 'intruder' | 'lost' | 'fool' | 'invited';
export type Part = 'guest' | 'lost' | 'intruder' | 'fool';
interface Guest {
  character: string;
  part: Part;
}

export type Phase = 'arrive' | 'feast' | 'vote' | 'guess' | 'reveal' | 'scores' | 'over';

interface State {
  step: string;
  phase: Phase;
  round: number;
  rounds: number;
  feastMs: number;
  voteMs: number;
  twoIntruders: boolean;
  clues: boolean;
  decrees: boolean;
  seats: string[];
  /** Pairs of places not used yet, shuffled. */
  pairs: number[];
  /** Positions in the lists of questions and decrees, shuffled. */
  questions: number[];
  decreeOrder: number[];
  kind: Kind;
  place: number;
  /** Everyone dealt into this round, those who left since included. */
  guests: Record<string, Guest>;
  /** Who asks the first question. */
  first: string;
  ready: string[];
  /** How often each player asked for other questions. */
  asked: Record<string, number>;
  /** How many decrees and clues this feast has had. */
  decreed: number;
  clued: number;
  /** Where the feast is not, in the order in which an intruder learns it. */
  elsewhere: number[];
  /** Null is a vote that everyone belongs here. */
  votes: Record<string, string | null>;
  /** How many the table may throw out. */
  limit: number;
  thrown: string[];
  guesses: Record<string, number>;
  /** The only uninvited guest left the game. */
  fled: boolean;
  gains: Record<string, number>;
  scores: Record<string, number>;
}

/** What a player's own invitation says. A lost guest gets the card of a normal one. */
export interface Card {
  part: 'guest' | 'intruder' | 'fool';
  place: string | null;
  character: string;
  ruledOut: string[];
}
export interface Row {
  seat: string;
  character: string;
  part: Part;
  /** Null is a vote of trust, and undefined could not be sent, hence "voted". */
  vote: string | null;
  voted: boolean;
  /** The place a caught guest named. */
  guess: string | null;
  points: number;
}
type Points = { seat: string; points: number }[];

export type View = {
  round: number;
  rounds: number;
  /** Whether this round could have any of the four guest lists. */
  anyList: boolean;
  /** How many intruders there are, if there are any. */
  limit: number;
  cues: Cue[];
} & (
  | { phase: 'arrive'; card: Card | null; ready: number; total: number; yourReady: boolean }
  | {
      phase: 'feast';
      card: Card | null;
      ready: number;
      needed: number;
      yourReady: boolean;
      first: string | null;
      decree: string | null;
      places: string[];
      ideas: string[] | null;
    }
  | {
      phase: 'vote';
      card: Card | null;
      choices: string[];
      mayTrust: boolean;
      voted: number;
      total: number;
      haveVoted: boolean;
      yourVote: string | null;
    }
  | {
      phase: 'guess';
      caught: string[];
      /** For a caught guest: where the feast could be, until they have named a place. */
      options: { value: number; label: string }[] | null;
      /** Where a lost guest thought they were. */
      believed: string | null;
    }
  | {
      phase: 'reveal';
      kind: Kind;
      place: string;
      mistakenFor: string | null;
      thrown: string[];
      fled: boolean;
      rows: Row[];
    }
  | { phase: 'scores'; scores: Points }
  | { phase: 'over'; scores: Points }
);

const ARRIVE_MS = 40_000;
const GUESS_MS = 45_000;
const REVEAL_MS = 30_000;
const SCORES_MS = 8_000;
const FEWEST = 3;
const DECREES_EACH = 3;
const CLUES_EACH = 5;
const PLACES_PER_CLUE = 3;
const IDEAS = 3;

const isUninvited = (guest: Guest | undefined) =>
  guest?.part === 'intruder' || guest?.part === 'lost';
const uninvited = ({ seats, guests }: State) => seats.filter((seat) => isUninvited(guests[seat]));

// --- Moving through a round ---

function pickKind(round: number, players: number, ctx: Context): Kind {
  // The first round teaches the game.
  if (round === 1) return 'intruder';
  const roll = ctx.random.int(1, 20);
  if (roll <= 7) return 'intruder';
  if (roll <= 13) return 'lost';
  if (roll <= 17) return players > FEWEST ? 'fool' : 'intruder';
  return 'invited';
}

function startRound(state: State, ctx: Context): State {
  const { random } = ctx;
  const { seats } = state;
  const round = state.round + 1;
  const kind = pickKind(round, seats.length, ctx);
  const limit = state.twoIntruders && seats.length >= TWO_INTRUDERS_FROM ? 2 : 1;
  const place = state.pairs[0]! * 2 + random.int(0, 1);

  const parts: Part[] = {
    intruder: Array<Part>(limit).fill('intruder'),
    lost: ['lost' as const],
    fool: [...Array<Part>(limit).fill('intruder'), 'fool' as const],
    invited: [],
  }[kind];
  const wanderers = random.shuffle(WANDERERS);
  const locals = random.shuffle(PLACES[place]!.guests);
  const strangers = random.shuffle(PLACES[twinOf(place)]!.guests);
  const guests: Record<string, Guest> = {};
  // At least one invited guest could be from anywhere, like an intruder. More of them are if
  // the place has too few characters of its own. The Fool always gets one of those.
  const invited = seats.length - parts.filter((part) => part !== 'fool').length;
  let wandering = Math.max(1, invited - locals.length);
  random.shuffle(seats).forEach((seat, i) => {
    const part = parts[i] ?? 'guest';
    const wanders = part === 'intruder' || (part === 'guest' && wandering-- > 0);
    const from = wanders ? wanderers : part === 'lost' ? strangers : locals;
    guests[seat] = { part, character: from.pop()! };
  });

  const all = PLACES.map((_, each) => each);
  return {
    ...state,
    step: `round-${round}-arrive`,
    phase: 'arrive',
    round,
    pairs: state.pairs.slice(1),
    questions: random.shuffle(state.questions),
    // Those just heard go to the back.
    decreeOrder: [
      ...state.decreeOrder.slice(state.decreed),
      ...state.decreeOrder.slice(0, state.decreed),
    ],
    kind,
    place,
    guests,
    first: random.pick(seats),
    ready: [],
    asked: {},
    decreed: 0,
    clued: 0,
    elsewhere: random.shuffle(all.filter((each) => each !== place)),
    votes: {},
    limit,
    thrown: [],
    guesses: {},
    fled: false,
    gains: {},
  };
}

const openFeast = (state: State): State => ({
  ...state,
  step: `round-${state.round}-feast`,
  phase: 'feast',
  ready: [],
});

const openVote = (state: State): State => ({
  ...state,
  step: `round-${state.round}-vote`,
  phase: 'vote',
});

/** Those with the most votes: at least two each, and more than for trusting everyone. */
function countVotes({ seats, votes, limit }: State): string[] {
  const cast = Object.values(votes);
  const count = (target: string | null) => cast.filter((vote) => vote === target).length;
  return seats.filter((seat) => {
    const against = count(seat);
    const rivals = seats.filter((other) => other !== seat && count(other) >= against);
    return against >= 2 && against > count(null) && rivals.length < limit;
  });
}

function closeVote(state: State): State {
  const counted = { ...state, thrown: countVotes(state) };
  return guessers(counted).length > 0
    ? { ...counted, step: `round-${state.round}-guess`, phase: 'guess' }
    : openReveal(counted);
}

/** Caught guests who have yet to name the place. */
const guessers = (state: State) =>
  uninvited(state).filter(
    (seat) => state.thrown.includes(seat) && state.guesses[seat] === undefined,
  );

function pointsFor(state: State, seat: string): number {
  const { guests, votes, thrown, guesses, place, kind, fled } = state;
  if (fled) return 0;
  const { part } = guests[seat]!;
  const out = thrown.includes(seat);
  if (part === 'fool') return out ? POINTS.foolThrown : 0;

  const vote = votes[seat];
  const voteIsRight =
    vote !== undefined && (vote === null ? kind === 'invited' : isUninvited(guests[vote]));
  let points = voteIsRight ? POINTS.rightVote : 0;
  if (part === 'guest') {
    const tableIsRight =
      kind === 'invited' ? thrown.length === 0 : thrown.some((each) => isUninvited(guests[each]));
    if (tableIsRight) points += POINTS.rightTable;
  } else if (!out) points += POINTS.escape;
  else if (guesses[seat] === place) points += POINTS.namedPlace;
  return points;
}

function openReveal(state: State): State {
  const gains = Object.fromEntries(state.seats.map((seat) => [seat, pointsFor(state, seat)]));
  return {
    ...state,
    step: `round-${state.round}-reveal`,
    phase: 'reveal',
    gains,
    scores: Object.fromEntries(
      state.seats.map((seat) => [seat, (state.scores[seat] ?? 0) + gains[seat]!]),
    ),
  };
}

const finish = (state: State): State => ({ ...state, step: 'over', phase: 'over' });

// --- Timers and moves ---

const decreeTimer = ({ round, decreed }: State) => `round-${round}-decree-${decreed + 1}`;
const clueTimer = ({ round, clued }: State) => `round-${round}-clue-${clued + 1}`;

function afterTimer(state: State, id: string, ctx: Context): State {
  switch (state.phase) {
    case 'arrive':
      return openFeast(state);
    case 'feast':
      if (id === decreeTimer(state)) return { ...state, decreed: state.decreed + 1 };
      if (id === clueTimer(state)) return { ...state, clued: state.clued + 1 };
      return openVote(state);
    case 'vote':
      return closeVote(state);
    case 'guess':
      return openReveal(state);
    case 'reveal':
      return state.round >= state.rounds
        ? finish(state)
        : { ...state, step: `round-${state.round}-scores`, phase: 'scores' };
    case 'scores':
      return startRound(state, ctx);
    case 'over':
      return state;
  }
}

const neededToVote = ({ seats }: State) => Math.floor(seats.length / 2) + 1;
const mayTrust = ({ round }: State) => round > 1;

/** Does not wait for a timer once enough players have acted. */
function moveOnIfDone(state: State): State {
  const { phase, seats, ready, votes } = state;
  if (phase === 'arrive' && ready.length >= seats.length) return openFeast(state);
  if (phase === 'feast' && ready.length >= neededToVote(state)) return openVote(state);
  if (phase === 'vote' && seats.every((seat) => votes[seat] !== undefined)) return closeVote(state);
  if (phase === 'guess' && guessers(state).length === 0) return openReveal(state);
  return state;
}

function without<Value>(record: Record<string, Value>, seat: string): Record<string, Value> {
  return Object.fromEntries(Object.entries(record).filter(([each]) => each !== seat));
}

function removePlayer(state: State, seat: string): State {
  const seats = state.seats.filter((each) => each !== seat);
  const left: State = {
    ...state,
    seats,
    ready: state.ready.filter((each) => each !== seat),
    gains: without(state.gains, seat),
    scores: without(state.scores, seat),
  };
  if (seats.length < FEWEST) return finish(left);
  if (state.phase === 'arrive' || state.phase === 'feast' || state.phase === 'vote') {
    // With nobody left to find, the round is over and pays nothing.
    if (state.kind !== 'invited' && uninvited(left).length === 0) {
      return openReveal({ ...left, votes: {}, fled: true });
    }
    left.votes = Object.fromEntries(
      Object.entries(state.votes).filter(([from, to]) => from !== seat && to !== seat),
    );
  }
  return moveOnIfDone(left);
}

// --- What everyone sees ---

const nameOf = (place: number) => PLACES[place]!.name;
/** In alphabetical order, so that the pairs do not show. */
const LISTED = PLACES.map((_, place) => place).sort((a, b) => (nameOf(a) < nameOf(b) ? -1 : 1));

const ruledOut = ({ elsewhere, clued }: State) => elsewhere.slice(0, clued * PLACES_PER_CLUE);

function cardOf(state: State, seat: string | null): Card | null {
  const guest = seat === null ? undefined : state.guests[seat];
  if (!guest) return null;
  const { part, character } = guest;
  if (part === 'intruder') {
    const names = ruledOut(state).map(nameOf).sort();
    return { part, place: null, character, ruledOut: names };
  }
  const place = part === 'lost' ? twinOf(state.place) : state.place;
  return {
    part: part === 'fool' ? 'fool' : 'guest',
    place: nameOf(place),
    character,
    ruledOut: [],
  };
}

function ideasFor({ questions, asked, seats }: State, seat: string): string[] {
  const start = (seats.indexOf(seat) * 5 + (asked[seat] ?? 0)) * IDEAS;
  return Array.from(
    { length: IDEAS },
    (_, i) => QUESTIONS[questions[(start + i) % questions.length]!]!,
  );
}

const decreeNow = ({ decreed, decreeOrder }: State) =>
  decreed === 0 ? null : DECREES[decreeOrder[decreed - 1]!]!;

const ranked = ({ seats, scores }: State): Points =>
  seats.map((seat) => ({ seat, points: scores[seat] ?? 0 })).sort((a, b) => b.points - a.points);

function cuesFor(state: State): Cue[] {
  const { step, phase, decreed } = state;
  const decree = decreeNow(state);
  const effect = { reveal: 'reveal', over: 'celebrate' }[phase as string] ?? 'phase';
  const cues: Cue[] = [{ id: step, kind: 'effect', name: effect }];
  const say = (id: string, text: string) => cues.push({ id, kind: 'narration', text });
  if (phase === 'arrive') say(`${step}-line`, 'Read your invitation, and show it to nobody.');
  if (phase === 'feast') {
    if (decree) {
      cues.push({ id: `${step}-decree-${decreed}`, kind: 'effect', name: 'phase' });
      say(`${step}-line-${decreed}`, `The host decrees: ${decree}`);
    } else say(`${step}-line`, 'Let the feast begin! Question your neighbors.');
  }
  if (phase === 'vote') say(`${step}-line`, 'The feast is over. Who does not belong here?');
  if (phase === 'reveal') say(`${step}-line`, `The feast was here: ${nameOf(state.place)}.`);
  return cues;
}

export default defineGame({
  manifest: {
    id: 'uninvited-guests',
    version: '1.0.0',
    sdk: '^0.1.0',
    players: { min: 4, max: 8 },
    display: 'optional',
    theme: 'castle-gate',
    summary: 'Question the other guests to find who does not belong. It might even be you.',
    minutes: 20,
  },

  config: z.object({
    rounds: z.int().min(1).max(5).default(3),
    feastSeconds: z
      .int()
      .min(60)
      .max(900)
      .default(300)
      .meta({ title: 'Seconds to question each other' }),
    voteSeconds: z.int().min(15).max(300).default(45).meta({ title: 'Seconds to vote' }),
    decrees: z.boolean().default(true).meta({
      title: 'Host’s decrees',
      description: 'Three times in each feast, the host changes how everyone must speak.',
    }),
    clues: z.boolean().default(false).meta({
      title: 'Clues for the intruder',
      description: 'The intruder’s phone slowly rules out places. Use it if intruders rarely win.',
    }),
    twoIntruders: z
      .boolean()
      .default(false)
      .meta({
        title: 'Two intruders',
        description: `They do not know each other. For ${TWO_INTRUDERS_FROM} or more players.`,
      }),
  }),

  moves: {
    ready: z.boolean(),
    ideas: z.literal(true),
    vote: z.string().nullable(),
    guess: z
      .int()
      .min(0)
      .max(PLACES.length - 1),
  },

  setupProblem: ({ twoIntruders }, players) =>
    twoIntruders && players < TWO_INTRUDERS_FROM
      ? `Two intruders need at least ${TWO_INTRUDERS_FROM} players.`
      : null,

  setup(ctx, config, players): State {
    const { random } = ctx;
    const seats = players.map(({ seat }) => seat);
    return startRound(
      {
        step: '',
        phase: 'arrive',
        round: 0,
        rounds: config.rounds,
        feastMs: config.feastSeconds * 1000,
        voteMs: config.voteSeconds * 1000,
        twoIntruders: config.twoIntruders,
        clues: config.clues,
        decrees: config.decrees,
        seats,
        pairs: random.shuffle(Array.from({ length: PAIR_COUNT }, (_, pair) => pair)),
        questions: QUESTIONS.map((_, question) => question),
        decreeOrder: random.shuffle(DECREES.map((_, decree) => decree)),
        kind: 'intruder',
        place: 0,
        guests: {},
        first: '',
        ready: [],
        asked: {},
        decreed: 0,
        clued: 0,
        elsewhere: [],
        votes: {},
        limit: 1,
        thrown: [],
        guesses: {},
        fled: false,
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
        const { phase } = state;
        switch (event.move) {
          case 'ready': {
            if (phase !== 'arrive' && phase !== 'feast') return state;
            const ready = state.ready.filter((each) => each !== seat);
            return moveOnIfDone({ ...state, ready: event.data ? [...ready, seat] : ready });
          }
          case 'ideas':
            if (phase !== 'feast') return state;
            return { ...state, asked: { ...state.asked, [seat]: (state.asked[seat] ?? 0) + 1 } };
          case 'vote': {
            const target = event.data;
            const allowed =
              target === null ? mayTrust(state) : target !== seat && state.seats.includes(target);
            if (phase !== 'vote' || !allowed) return state;
            return moveOnIfDone({ ...state, votes: { ...state.votes, [seat]: target } });
          }
          case 'guess':
            if (phase !== 'guess' || !guessers(state).includes(seat)) return state;
            return moveOnIfDone({ ...state, guesses: { ...state.guesses, [seat]: event.data } });
        }
        return state;
      }
      case 'timer':
        return afterTimer(state, event.id, ctx);
      case 'command':
        return event.command.name === 'removePlayer'
          ? removePlayer(state, event.command.seat)
          : state;
      default:
        return state;
    }
  },

  /** Clues are timed in every round, or their absence would tell that there is no intruder. */
  timers(state) {
    const { step, phase, feastMs, voteMs, decrees, decreed, clues, clued } = state;
    if (phase === 'over') return [];
    const durationMs = {
      arrive: ARRIVE_MS,
      feast: feastMs,
      vote: voteMs,
      guess: GUESS_MS,
      reveal: REVEAL_MS,
      scores: SCORES_MS,
    }[phase];
    const timers = [{ id: step, durationMs, adjustable: true }];
    if (phase !== 'feast') return timers;
    // The last of each comes a while before the end.
    if (decrees && decreed < DECREES_EACH) {
      const every = Math.round(feastMs / (DECREES_EACH + 1));
      timers.push({ id: decreeTimer(state), durationMs: every, adjustable: false });
    }
    if (clues && clued < CLUES_EACH) {
      const every = Math.round(feastMs / (CLUES_EACH + 1));
      timers.push({ id: clueTimer(state), durationMs: every, adjustable: false });
    }
    return timers;
  },

  view(state, viewer): View {
    const { phase, round, rounds, limit, seats, ready, votes, guests, guesses, place } = state;
    const seat = viewer.kind === 'player' ? viewer.seat : null;
    const shared = { round, rounds, anyList: round > 1, limit, cues: cuesFor(state) };
    const yourReady = seat !== null && ready.includes(seat);

    switch (phase) {
      case 'arrive':
        return {
          ...shared,
          phase,
          card: cardOf(state, seat),
          ready: ready.length,
          total: seats.length,
          yourReady,
        };
      case 'feast':
        return {
          ...shared,
          phase,
          card: cardOf(state, seat),
          ready: ready.length,
          needed: neededToVote(state),
          yourReady,
          first: seats.includes(state.first) ? state.first : null,
          decree: decreeNow(state),
          places: LISTED.map(nameOf),
          ideas: seat === null ? null : ideasFor(state, seat),
        };
      case 'vote': {
        const yours = seat === null ? undefined : votes[seat];
        return {
          ...shared,
          phase,
          card: cardOf(state, seat),
          choices: seats.filter((each) => each !== seat),
          mayTrust: mayTrust(state),
          voted: Object.keys(votes).length,
          total: seats.length,
          haveVoted: yours !== undefined,
          yourVote: yours ?? null,
        };
      }
      case 'guess': {
        const guessing = seat !== null && guessers(state).includes(seat);
        const part = guessing ? guests[seat]!.part : null;
        // A lost guest now knows one place that it was not.
        const excluded = part === 'lost' ? [twinOf(place)] : ruledOut(state);
        return {
          ...shared,
          phase,
          caught: state.thrown.filter((each) => isUninvited(guests[each])),
          options: guessing
            ? LISTED.filter((each) => !excluded.includes(each)).map((value) => ({
                value,
                label: nameOf(value),
              }))
            : null,
          believed: part === 'lost' ? nameOf(twinOf(place)) : null,
        };
      }
      case 'reveal':
        return {
          ...shared,
          phase,
          kind: state.kind,
          place: nameOf(place),
          mistakenFor: state.kind === 'lost' ? nameOf(twinOf(place)) : null,
          thrown: state.thrown,
          fled: state.fled,
          rows: seats.map((each) => ({
            seat: each,
            ...guests[each]!,
            vote: votes[each] ?? null,
            voted: votes[each] !== undefined,
            guess: guesses[each] === undefined ? null : nameOf(guesses[each]),
            points: state.gains[each] ?? 0,
          })),
        };
      case 'scores':
      case 'over':
        return { ...shared, phase, scores: ranked(state) };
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
