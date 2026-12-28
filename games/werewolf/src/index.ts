// Werewolf. The rules are described in RULES.md.
import { defineGame, z, type Context, type Cue, type Viewer } from '@kingdom-party/sdk';
import narration from './narration.json' with { type: 'json' };
import {
  balancedMix,
  customMix,
  killsFirstNight,
  listOf,
  mixProblem,
  randomMix,
  ROLES,
  sideOf,
  type Mix,
  type Role,
  type Side,
} from './roles.ts';

type Phase =
  'roles' | 'choices' | 'responses' | 'dawn' | 'shot' | 'discussion' | 'vote' | 'verdict' | 'over';

/** What a player was asked to do, or did. "pass" is a deliberate no. */
type Task =
  'kill' | 'see' | 'protect' | 'suspect' | 'heal' | 'poison' | 'trust' | 'vote' | 'shoot' | 'pass';
interface Answer {
  task: Task;
  seat: string | null;
}
type Answers = Record<string, Answer>;

interface Night {
  choices: Answers;
  responses: Answers;
  /** Whom the wolves settled on. */
  victim: string | null;
}
interface Day {
  votes: Answers;
  removed: string | null;
}
interface Death {
  seat: string;
  cause: 'wolves' | 'poison' | 'vote' | 'shot' | 'left';
  day: number;
  /** Which moment of that day it belongs to. */
  at: 'dawn' | 'vote';
}

export interface State {
  step: string;
  phase: Phase;
  /** Night 1 comes before day 1. */
  day: number;
  /** The latest moment at which deaths were announced. */
  at: 'dawn' | 'vote' | null;
  seats: string[];
  names: Record<string, string>;
  roles: Record<string, Role>;
  mix: Mix;
  settings: {
    showRoles: boolean;
    revealOnDeath: boolean;
    firstNightKill: boolean;
    discussionMs: number;
    narration: 'App voice' | 'Lead reads aloud' | 'Silent text';
  };
  /** Taken out by the lead or host. They die at the next dawn or vote result. */
  leaving: string[];
  deaths: Death[];
  /** Hunters who died and have yet to shoot, in turn. */
  shooters: string[];
  shots: number;
  /** Votes being cast. They join "days" when the vote closes. */
  votes: Answers;
  nights: Night[];
  days: Day[];
  winner: Side | null;
  /** The line for this phase, then two alternatives. */
  lines: string[];
}

/** One question to one player. The same shape for everybody, whatever their role. */
export interface Turn {
  task: Task;
  /** The same for everybody. */
  choices: string[];
  /** Those among the choices that this player may not pick. */
  cannot: string[];
  answer: Answer | null;
  /** For the Witch: whom the wolves attack tonight, and whether that can be undone. */
  victim: string | null;
  canHeal: boolean;
}

export interface View {
  phase: Phase;
  day: number;
  /** "role" is null unless this viewer may know it. */
  players: { seat: string; alive: boolean; leaving: boolean; role: Role | null }[];
  /** The roles in play, or null if the setup hides them. */
  roleList: { role: Role; count: number }[] | null;
  /** Whether the wolves are held back tonight. */
  quietNight: boolean;
  me: { role: Role; side: Side } | null;
  turn: Turn | null;
  /** For werewolves: what the pack is choosing. */
  pack: { seat: string; choice: string | null }[];
  /** For the Seer: everything learned so far. */
  findings: { night: number; seat: string; wolf: boolean }[];
  progress: { answered: number; total: number } | null;
  shooter: string | null;
  /** The latest deaths. "night" says no more than that. */
  news: { seat: string; cause: 'night' | 'vote' | 'shot' | 'left' }[];
  /** How everyone voted, once the vote has closed. */
  votes: { seat: string; vote: string | null }[] | null;
  winner: Side | null;
  /** Everything that happened. Only for players who are out, and for all at the end. */
  recap: { nights: Night[]; days: Day[]; deaths: Death[] } | null;
  narration: { mode: 'voice' | 'lead' | 'text'; text: string; ideas: string[] };
  cues: Cue[];
}

const SECOND = 1000;
const MODES = { 'App voice': 'voice', 'Lead reads aloud': 'lead', 'Silent text': 'text' } as const;

// --- Reading the state ---

const isDead = (state: State, seat: string) => state.deaths.some((death) => death.seat === seat);
function living({ seats, deaths }: State): string[] {
  const dead = new Set(deaths.map(({ seat }) => seat));
  return seats.filter((seat) => !dead.has(seat));
}
/** Those who can still act, and be acted on. */
const present = (state: State) => living(state).filter((seat) => !state.leaving.includes(seat));
const isWolf = (state: State, seat: string) => state.roles[seat] === 'werewolf';
const tonight = (state: State): Night | undefined =>
  state.phase === 'choices' || state.phase === 'responses' ? state.nights.at(-1) : undefined;
const isQuiet = (state: State) => state.day === 1 && !state.settings.firstNightKill;

/** The answers this phase is collecting from everyone, or null if it is not. */
function collecting(state: State): Answers | null {
  if (state.phase === 'choices') return state.nights.at(-1)!.choices;
  if (state.phase === 'responses') return state.nights.at(-1)!.responses;
  return state.phase === 'vote' ? state.votes : null;
}

/** Whether a Witch used this potion on an earlier night. */
const hasUsed = (state: State, seat: string, potion: 'heal' | 'poison') =>
  state.nights.slice(0, -1).some(({ responses }) => responses[seat]?.task === potion);

/** What this player is being asked, or null if nothing. */
function turnFor(state: State, seat: string): Turn | null {
  const { phase, shooters, nights } = state;
  const shooting = phase === 'shot' && shooters[0] === seat;
  const answers = collecting(state);
  if (!shooting && (!answers || !present(state).includes(seat))) return null;

  const role = state.roles[seat]!;
  const turn: Turn = {
    task: 'suspect',
    choices: present(state),
    cannot: [seat],
    answer: answers?.[seat] ?? null,
    victim: null,
    canHeal: false,
  };
  if (shooting) return { ...turn, task: 'shoot', cannot: [] };
  if (phase === 'vote') return { ...turn, task: 'vote' };
  if (phase === 'choices') {
    if (role === 'werewolf' && !isQuiet(state)) {
      return { ...turn, task: 'kill', cannot: living(state).filter((each) => isWolf(state, each)) };
    }
    if (role === 'seer') return { ...turn, task: 'see' };
    if (role === 'doctor') {
      const last = nights.at(-2)?.choices[seat]?.seat;
      return { ...turn, task: 'protect', cannot: last ? [last] : [] };
    }
    return turn;
  }
  if (role !== 'witch') return { ...turn, task: 'trust' };
  const { victim } = nights.at(-1)!;
  const canPoison = state.day > 1 && !hasUsed(state, seat, 'poison');
  return {
    ...turn,
    task: canPoison ? 'poison' : 'trust',
    victim,
    canHeal: victim !== null && !hasUsed(state, seat, 'heal'),
  };
}

const mayPick = ({ choices, cannot }: Turn, seat: string) =>
  choices.includes(seat) && !cannot.includes(seat);

/** The seats named most often, and how often. "null" counts as a name. */
function leaders(picks: (string | null)[]): (string | null)[] {
  const counts = new Map<string | null, number>();
  for (const pick of picks) counts.set(pick, (counts.get(pick) ?? 0) + 1);
  const most = Math.max(...counts.values());
  return [...counts].filter(([, count]) => count === most).map(([pick]) => pick);
}

function winnerOf(state: State): Side | null {
  const alive = living(state);
  const wolves = alive.filter((seat) => isWolf(state, seat)).length;
  if (wolves === 0) return 'village';
  return wolves >= alive.length - wolves ? 'wolves' : null;
}

const newsOf = ({ deaths, day, at }: State) =>
  deaths.filter((death) => death.day === day && death.at === at);

// --- Moving the game on ---

function enter(
  state: State,
  phase: Phase,
  ctx: Context,
  line: keyof typeof narration,
  who: string[] = [],
): State {
  const names = who.map((seat) => state.names[seat]!);
  const last = names.pop() ?? '';
  const list = names.length > 0 ? `${names.join(', ')} and ${last}` : last;
  return {
    ...state,
    phase,
    step: phase === 'shot' ? `shot-${state.shots}` : `${phase}-${state.day}`,
    lines: ctx.random
      .shuffle(narration[line])
      .slice(0, 3)
      .map((text) => text.replaceAll('{names}', () => list)),
  };
}

function beginNight(state: State, ctx: Context): State {
  const night: Night = { choices: {}, responses: {}, victim: null };
  const next = { ...state, day: state.day + 1, nights: [...state.nights, night] };
  return enter(next, 'choices', ctx, 'choices');
}

const changeNight = (state: State, change: Partial<Night>): State => ({
  ...state,
  nights: [...state.nights.slice(0, -1), { ...state.nights.at(-1)!, ...change }],
});

/** The wolves settle on a victim, and the night moves to its second step. */
function endChoices(state: State, ctx: Context): State {
  const picks = Object.values(state.nights.at(-1)!.choices)
    .filter(({ task }) => task === 'kill')
    .map(({ seat }) => seat);
  const victim = picks.length > 0 ? ctx.random.pick(leaders(picks)) : null;
  return enter(changeNight(state, { victim }), 'responses', ctx, 'responses');
}

/** Everything chosen in the night happens at once. */
function endResponses(state: State, ctx: Context): State {
  const { choices, responses, victim } = state.nights.at(-1)!;
  const [chosen, answered] = [Object.values(choices), Object.values(responses)];
  const saved =
    chosen.some(({ task, seat }) => task === 'protect' && seat === victim) ||
    answered.some(({ task }) => task === 'heal');
  const causes = new Map<string, Death['cause']>();
  if (victim && !saved) causes.set(victim, 'wolves');
  for (const { task, seat } of answered) if (task === 'poison') causes.set(seat!, 'poison');
  const next = bury(state, 'dawn', causes);
  const dead = newsOf(next).map(({ seat }) => seat);
  return enter(next, 'dawn', ctx, dead.length > 0 ? 'dawn-deaths' : 'dawn-quiet', dead);
}

function endVote(state: State, ctx: Context): State {
  const top = leaders(Object.values(state.votes).map(({ seat }) => seat));
  const removed = top.length === 1 ? top[0]! : null;
  const days = [...state.days, { votes: state.votes, removed }];
  const causes = new Map<string, Death['cause']>(removed ? [[removed, 'vote']] : []);
  const next = bury({ ...state, days, votes: {} }, 'vote', causes);
  return enter(next, 'verdict', ctx, removed ? 'verdict-out' : 'verdict-nobody', [removed ?? '']);
}

/** Records deaths, together with those of players who left. In seat order, which says nothing. */
function bury(state: State, at: 'dawn' | 'vote', causes: Map<string, Death['cause']>): State {
  for (const seat of living(state)) if (state.leaving.includes(seat)) causes.set(seat, 'left');
  const seats = living(state).filter((seat) => causes.has(seat));
  const deaths = seats.map((seat) => ({ seat, cause: causes.get(seat)!, day: state.day, at }));
  return {
    ...state,
    at,
    deaths: [...state.deaths, ...deaths],
    shooters: seats.filter((seat) => mayShoot(state, seat)),
  };
}

const mayShoot = (state: State, seat: string) =>
  state.roles[seat] === 'hunter' && !state.leaving.includes(seat);

/** After deaths: the next Hunter shoots, or a side has won, or the game goes on. */
function goOn(state: State, ctx: Context): State {
  const [shooter] = state.shooters;
  if (shooter && present(state).length > 0) {
    return enter({ ...state, shots: state.shots + 1 }, 'shot', ctx, 'shot', [shooter]);
  }
  const winner = winnerOf(state);
  if (winner) {
    const line = winner === 'village' ? 'village-wins' : 'wolves-win';
    return enter({ ...state, shooters: [], winner }, 'over', ctx, line);
  }
  const next = { ...state, shooters: [] };
  return state.at === 'dawn' ? enter(next, 'discussion', ctx, 'discussion') : beginNight(next, ctx);
}

function endShot(state: State, target: string | null, ctx: Context): State {
  const next = { ...state, shooters: state.shooters.slice(1) };
  if (target === null) return goOn(next, ctx);
  const death: Death = { seat: target, cause: 'shot', day: state.day, at: state.at! };
  const shooters = mayShoot(state, target) ? [...next.shooters, target] : next.shooters;
  return goOn({ ...next, shooters, deaths: [...state.deaths, death] }, ctx);
}

/** Closes the present phase, because time ran out or everyone has answered. */
function close(state: State, ctx: Context): State {
  switch (state.phase) {
    case 'roles':
      return beginNight(state, ctx);
    case 'choices':
      return endChoices(state, ctx);
    case 'responses':
      return endResponses(state, ctx);
    case 'dawn':
    case 'verdict':
      return goOn(state, ctx);
    case 'shot':
      return endShot(state, null, ctx);
    case 'discussion':
      return enter({ ...state, votes: {} }, 'vote', ctx, 'vote');
    case 'vote':
      return endVote(state, ctx);
    case 'over':
      return state;
  }
}

function closeIfAnswered(state: State, ctx: Context): State {
  const answers = collecting(state);
  return answers && present(state).every((seat) => answers[seat]) ? close(state, ctx) : state;
}

function record(state: State, seat: string, answer: Answer, ctx: Context): State {
  const answers = { ...collecting(state), [seat]: answer };
  if (state.phase === 'vote') return closeIfAnswered({ ...state, votes: answers }, ctx);
  const change = state.phase === 'choices' ? { choices: answers } : { responses: answers };
  return closeIfAnswered(changeNight(state, change), ctx);
}

// --- The game ---

const count = (most: number, usual: number) => z.int().min(0).max(most).default(usual);

const Config = z.object({
  roleMix: z.enum(['Balanced', 'Custom', 'Random']).default('Balanced'),
  custom: z
    .object({
      werewolves: z.int().min(1).max(7).default(1),
      seers: count(15, 1),
      doctors: count(15, 1),
      hunters: count(15, 0),
      witches: count(15, 0),
    })
    .prefault({})
    .meta({
      title: 'Custom role mix',
      description: 'Used only if the role mix is Custom. Everyone else is a villager.',
    }),
  showRoles: z.boolean().default(true).meta({
    title: 'Show which roles are in play',
  }),
  revealOnDeath: z.boolean().default(true).meta({ title: 'Reveal roles on death' }),
  firstNightKill: z
    .enum(['By number of players', 'Yes', 'No'])
    .default('By number of players')
    .describe('By number of players: no with 6 or 7, otherwise yes.'),
  discussionMinutes: z.int().min(1).max(10).default(3),
  narration: z.enum(['App voice', 'Lead reads aloud', 'Silent text']).default('Silent text'),
});

const customFrom = ({ custom }: z.output<typeof Config>, players: number) =>
  customMix(
    {
      werewolf: custom.werewolves,
      seer: custom.seers,
      doctor: custom.doctors,
      hunter: custom.hunters,
      witch: custom.witches,
    },
    players,
  );

const Seat = z.string().max(20);

export default defineGame({
  manifest: {
    id: 'werewolf',
    version: '1.0.0',
    sdk: '^0.1.0',
    players: { min: 4, max: 16 },
    display: 'optional',
    theme: 'night-village',
    summary: 'Find the werewolves hiding in the village before they outnumber you.',
    minutes: 20,
  },

  config: Config,

  moves: {
    /** The first step of the night. */
    choose: Seat,
    /** The second: a name, or a word from those who may use it. */
    respond: z.union([z.object({ seat: Seat }), z.enum(['heal', 'pass'])]),
    vote: Seat.nullable(),
    shoot: Seat.nullable(),
  },

  setupProblem: (config, players) =>
    config.roleMix === 'Custom' ? mixProblem(customFrom(config, players), players) : null,

  setup(ctx, config, players): State {
    const total = players.length;
    const mix =
      config.roleMix === 'Custom'
        ? customFrom(config, total)
        : config.roleMix === 'Random'
          ? randomMix(total, ctx.random)
          : balancedMix(total);
    const seats = players.map(({ seat }) => seat);
    const dealt = ctx.random.shuffle(listOf(mix));
    const { firstNightKill } = config;
    const state: State = {
      step: '',
      phase: 'roles',
      day: 0,
      at: null,
      seats,
      names: Object.fromEntries(players.map(({ seat, name }) => [seat, name])),
      roles: Object.fromEntries(seats.map((seat, i) => [seat, dealt[i]!])),
      mix,
      settings: {
        showRoles: config.showRoles,
        revealOnDeath: config.revealOnDeath,
        firstNightKill:
          firstNightKill === 'By number of players'
            ? killsFirstNight(total)
            : firstNightKill === 'Yes',
        discussionMs: config.discussionMinutes * 60 * SECOND,
        narration: config.narration,
      },
      leaving: [],
      deaths: [],
      shooters: [],
      shots: 0,
      votes: {},
      nights: [],
      days: [],
      winner: null,
      lines: [],
    };
    return enter(state, 'roles', ctx, 'roles');
  },

  reduce(state, event, ctx): State {
    if (event.type === 'timer') return close(state, ctx);
    if (event.type === 'command') {
      const { command } = event;
      if (command.name !== 'removePlayer') return state;
      const { seat } = command;
      const next = {
        ...state,
        leaving: [...state.leaving, seat],
        shooters: state.shooters.filter((each) => each !== seat),
      };
      // Nobody is left to take the shot everyone is waiting for.
      if (state.phase === 'shot' && state.shooters[0] === seat) return goOn(next, ctx);
      return closeIfAnswered(next, ctx);
    }
    if (event.type !== 'move') return state;

    const { seat, move, data } = event;
    const turn = turnFor(state, seat);
    if (!turn) return state;
    const { phase } = state;
    if (move === 'choose' && phase === 'choices') {
      return mayPick(turn, data)
        ? record(state, seat, { task: turn.task, seat: data }, ctx)
        : state;
    }
    if (move === 'respond' && phase === 'responses') {
      if (data === 'pass') return record(state, seat, { task: 'pass', seat: null }, ctx);
      if (data === 'heal') {
        return turn.canHeal ? record(state, seat, { task: 'heal', seat: turn.victim }, ctx) : state;
      }
      return mayPick(turn, data.seat)
        ? record(state, seat, { task: turn.task, seat: data.seat }, ctx)
        : state;
    }
    if (move === 'vote' && phase === 'vote') {
      return data === null || mayPick(turn, data)
        ? record(state, seat, { task: 'vote', seat: data }, ctx)
        : state;
    }
    if (move === 'shoot' && phase === 'shot') {
      return data === null || mayPick(turn, data) ? endShot(state, data, ctx) : state;
    }
    return state;
  },

  timers({ phase, step, settings }) {
    const timer = (seconds: number, adjustable = false) => [
      { id: step, durationMs: seconds * SECOND, adjustable },
    ];
    switch (phase) {
      case 'roles':
        return timer(30, true);
      case 'choices':
        return timer(30);
      case 'responses':
      case 'shot':
        return timer(20);
      case 'dawn':
      case 'verdict':
        return timer(10, true);
      case 'discussion':
        return timer(settings.discussionMs / SECOND, true);
      case 'vote':
        return timer(45);
      case 'over':
        return [];
    }
  },

  // A Hunter who has yet to shoot must not see everyone's role first.
  out: (state) =>
    state.deaths.map(({ seat }) => seat).filter((seat) => !state.shooters.includes(seat)),

  view: viewFor,

  result(state) {
    if (!state.winner) return null;
    const winners = state.seats.filter((seat) => sideOf(state.roles[seat]!) === state.winner);
    return {
      kind: 'teams',
      winners,
      losers: state.seats.filter((seat) => !winners.includes(seat)),
      bonus: Object.fromEntries(
        winners.filter((seat) => !isDead(state, seat)).map((seat) => [seat, 1]),
      ),
    };
  },
});

/** The order in which people voted is nobody's business. */
function votesInSeatOrder({ seats, days }: State): View['votes'] {
  const { votes } = days.at(-1)!;
  return seats.filter((seat) => votes[seat]).map((seat) => ({ seat, vote: votes[seat]!.seat }));
}

/** The same on every device. */
function cuesFor({ phase, step, settings, lines }: State): Cue[] {
  const name =
    phase === 'over' ? 'celebrate' : phase === 'dawn' || phase === 'verdict' ? 'reveal' : 'phase';
  const effect: Cue = { id: `${step}-effect`, kind: 'effect', name };
  if (MODES[settings.narration] !== 'voice') return [effect];
  return [effect, { id: `${step}-line`, kind: 'narration', text: lines[0]! }];
}

/** The only place that decides who may know what. */
function viewFor(state: State, viewer: Viewer): View {
  const { phase, settings, roles, nights, days, deaths } = state;
  const knowsAll = phase === 'over' || viewer.kind === 'out';
  const seat = viewer.kind === 'player' ? viewer.seat : null;
  const role = seat && roles[seat]!;
  const mayKnow = (other: string) =>
    knowsAll ||
    other === seat ||
    (role === 'werewolf' && isWolf(state, other)) ||
    (settings.revealOnDeath && isDead(state, other));

  const night = tonight(state);
  const answers = collecting(state);
  const turn = seat && turnFor(state, seat);
  const closed = phase === 'choices' ? nights.slice(0, -1) : nights;
  const mode = MODES[settings.narration];
  const [text = '', ...ideas] = state.lines;
  const mySeat = viewer.kind === 'public' ? null : viewer.seat;

  return {
    phase,
    day: state.day,
    players: state.seats.map((each) => ({
      seat: each,
      alive: !isDead(state, each),
      leaving: state.leaving.includes(each),
      role: mayKnow(each) ? roles[each]! : null,
    })),
    roleList: settings.showRoles
      ? ROLES.filter((each) => state.mix[each] > 0).map((each) => ({
          role: each,
          count: state.mix[each],
        }))
      : null,
    quietNight: night !== undefined && isQuiet(state),
    me: mySeat ? { role: roles[mySeat]!, side: sideOf(roles[mySeat]!) } : null,
    turn: turn || null,
    pack:
      phase === 'choices' && turn && turn.task === 'kill'
        ? present(state)
            .filter((each) => isWolf(state, each))
            .map((each) => ({ seat: each, choice: night?.choices[each]?.seat ?? null }))
        : [],
    findings: closed.flatMap(({ choices }, index) => {
      const seen = seat && choices[seat]?.task === 'see' && choices[seat].seat;
      return seen ? [{ night: index + 1, seat: seen, wolf: isWolf(state, seen) }] : [];
    }),
    progress: answers && {
      answered: present(state).filter((each) => answers[each]).length,
      total: present(state).length,
    },
    shooter: phase === 'shot' ? state.shooters[0]! : null,
    news: newsOf(state).map(({ seat: each, cause }) => ({
      seat: each,
      cause: cause === 'wolves' || cause === 'poison' ? 'night' : cause,
    })),
    votes: state.at === 'vote' ? votesInSeatOrder(state) : null,
    winner: state.winner,
    recap: knowsAll ? { nights, days, deaths } : null,
    narration: { mode, text, ideas: mode === 'lead' ? ideas : [] },
    cues: cuesFor(state),
  };
}
