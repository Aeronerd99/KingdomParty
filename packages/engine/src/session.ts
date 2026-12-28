import {
  ResultSchema,
  type BaseState,
  type GameDefinition,
  type GameEvent,
  type Player,
  type Result,
  type StreamChunk,
  type TimerSpec,
  type Viewer,
} from './contract.ts';
import { freezePlain } from './plain.ts';
import { createRandom } from './random.ts';

export interface RunningTimer {
  id: string;
  /** Measured at the session's "now". */
  remainingMs: number;
  adjustable: boolean;
}

/** One game in progress. It is plain JSON, so saving it is a complete snapshot. */
export interface Session {
  game: { id: string; version: string };
  players: Player[];
  removed: string[];
  /** Secret. Only frameFor() may turn this into something a device sees. */
  state: BaseState;
  random: number;
  paused: boolean;
  now: number;
  timers: RunningTimer[];
  result: Result | null;
}

export type Input =
  | { type: 'tick' }
  | { type: 'move'; seat: string; step: string; move: string; data: unknown }
  | { type: 'playerAway' | 'playerBack' | 'removePlayer'; seat: string }
  | { type: 'addPlayer'; player: Player }
  /** What checkChunk() let through during a step that has ended. */
  | { type: 'stream'; step: string; chunks: readonly StreamChunk[] }
  | { type: 'pause' | 'resume' }
  | { type: 'extendTimer'; step: string; id: string; ms: number }
  | { type: 'skipTimer'; step: string; id: string };

export type Rejection =
  | 'finished'
  | 'paused'
  | 'unknown-seat'
  | 'out'
  | 'wrong-step'
  | 'unknown-move'
  | 'invalid-move'
  | 'seat-taken'
  | 'not-allowed'
  | 'unknown-timer'
  | 'not-adjustable'
  | 'invalid-time';

export interface Outcome {
  /** Always keep this, even after a rejection: timers may have fired first. */
  session: Session;
  rejected: Rejection | null;
}

/** Everything one device may know about the game. */
export interface Frame {
  /** Who this frame is for. */
  viewer: Viewer;
  step: string;
  paused: boolean;
  timers: RunningTimer[];
  view: unknown;
  result: Result | null;
}

export interface StartOptions {
  game: GameDefinition;
  config: unknown;
  players: readonly Player[];
  seed: number;
  now: number;
  /** What memoryOf() last gave for this game. */
  memory?: unknown;
}

/** Throws if the config or the number of players does not suit the game. */
export function start({ game, config, players, seed, now, memory }: StartOptions): Session {
  const { id, version, players: allowed } = game.manifest;
  if (players.length < allowed.min || players.length > allowed.max) {
    throw new Error(`${id} needs ${allowed.min} to ${allowed.max} players`);
  }
  if (new Set(players.map((player) => player.seat)).size !== players.length) {
    throw new Error('Two players have the same seat');
  }
  const seated = freezePlain(
    players.map((player) => ({ ...player })),
    'players',
  );
  const settings: unknown = game.config.parse(config);
  const problem = game.setupProblem?.(settings, players.length);
  if (problem) throw new Error(problem);
  const random = createRandom(seed);
  const state = game.setup({ now, random }, settings, seated, memory);
  return settle(
    game,
    {
      game: { id, version },
      players: seated,
      removed: [],
      state,
      random: random.position,
      paused: false,
      now,
      timers: [],
      result: null,
    },
    state,
  );
}

/**
 * Continues a saved session, paused, without counting the time since it was saved.
 * Throws if it belongs to another game or version. A server that finds a long gap
 * between ticks (the host computer slept) should use this instead of dispatch,
 * which would fire every timer that came due in the gap.
 */
export function restore(game: GameDefinition, snapshot: unknown, now: number): Session {
  const session = snapshot as Session;
  const { id, version } = game.manifest;
  if (session.game.id !== id || session.game.version !== version) {
    throw new Error(
      `The snapshot is from ${session.game.id} ${session.game.version}, not ${id} ${version}`,
    );
  }
  // A finished game cannot be resumed, so it must not be paused.
  const paused = session.result ? session.paused : true;
  return { ...session, state: freezePlain(session.state, 'state'), paused, now };
}

/** The only way to change a session. A game that throws leaves the old session intact. */
export function dispatch(
  game: GameDefinition,
  before: Session,
  input: Input,
  now: number,
): Outcome {
  // Deadlines come first, so a tap that arrives late is judged in the new step.
  const session = advance(game, before, now);
  const accept = (next: Session): Outcome => ({ session: next, rejected: null });
  const reject = (rejected: Rejection): Outcome => ({ session, rejected });

  if (input.type === 'tick') return accept(session);
  if (session.result) return reject('finished');

  switch (input.type) {
    case 'pause':
      return accept({ ...session, paused: true });
    case 'resume':
      return accept({ ...session, paused: false });

    case 'extendTimer':
    case 'skipTimer': {
      if (input.step !== session.state.step) return reject('wrong-step');
      const timer = session.timers.find(({ id }) => id === input.id);
      if (!timer) return reject('unknown-timer');
      if (!timer.adjustable) return reject('not-adjustable');
      if (input.type === 'skipTimer') {
        return session.paused ? reject('paused') : accept(fire(game, session, timer));
      }
      if (!Number.isFinite(input.ms) || input.ms <= 0) return reject('invalid-time');
      const extended = { ...timer, remainingMs: timer.remainingMs + input.ms };
      return accept({
        ...session,
        timers: session.timers.map((other) => (other === timer ? extended : other)),
      });
    }

    case 'addPlayer': {
      const { seat } = input.player;
      if (session.players.some((player) => player.seat === seat)) return reject('seat-taken');
      const seated = session.players.length - session.removed.length;
      if (game.manifest.lateJoin !== 'allow' || seated >= game.manifest.players.max) {
        return reject('not-allowed');
      }
      const player = { ...input.player };
      const joined = { ...session, players: [...session.players, player] };
      return accept(
        apply(game, joined, { type: 'command', command: { name: 'addPlayer', player } }),
      );
    }

    case 'removePlayer': {
      const { seat } = input;
      if (!isSeated(session, seat)) return reject('unknown-seat');
      const left = { ...session, removed: [...session.removed, seat] };
      return accept(
        apply(game, left, { type: 'command', command: { name: 'removePlayer', seat } }),
      );
    }

    case 'playerAway':
    case 'playerBack':
      if (!isSeated(session, input.seat)) return reject('unknown-seat');
      return accept(apply(game, session, { type: input.type, seat: input.seat }));

    case 'stream': {
      const chunks = freezePlain([...input.chunks], 'chunks');
      return accept(apply(game, session, { type: 'stream', step: input.step, chunks }));
    }

    case 'move': {
      const viewer = viewerFor(game, session, input.seat);
      if (viewer.kind === 'public') return reject('unknown-seat');
      if (session.paused) return reject('paused');
      if (input.step !== session.state.step) return reject('wrong-step');
      if (viewer.kind === 'out') return reject('out');
      const schema = Object.hasOwn(game.moves, input.move) ? game.moves[input.move] : undefined;
      if (!schema) return reject('unknown-move');
      const parsed = schema.safeParse(input.data);
      if (!parsed.success) return reject('invalid-move');
      const { seat, move } = input;
      return accept(apply(game, session, { type: 'move', seat, move, data: parsed.data }));
    }
  }
}

/** Checks one piece of live input. It never changes the session, so there is nothing to save. */
export function checkChunk(
  game: GameDefinition,
  session: Session,
  { seat, step, data }: { seat: string; step: string; data: unknown },
): { chunk: StreamChunk } | { rejected: Rejection } {
  if (session.result) return { rejected: 'finished' };
  const viewer = viewerFor(game, session, seat);
  if (viewer.kind === 'public') return { rejected: 'unknown-seat' };
  if (session.paused) return { rejected: 'paused' };
  if (step !== session.state.step) return { rejected: 'wrong-step' };
  if (viewer.kind === 'out') return { rejected: 'out' };
  if (!game.stream?.from(session.state).includes(seat)) return { rejected: 'not-allowed' };
  const parsed = game.stream.data.safeParse(data);
  if (!parsed.success) return { rejected: 'invalid-move' };
  return { chunk: { seat, data: parsed.data as unknown } };
}

/** Who a device counts as. Pass null for a display. */
export function viewerFor(game: GameDefinition, session: Session, seat: string | null): Viewer {
  if (seat === null || !isSeated(session, seat)) return { kind: 'public' };
  return { kind: game.out?.(session.state).includes(seat) ? 'out' : 'player', seat };
}

/** What one device may see. Pass null for a display. */
export function frameFor(game: GameDefinition, session: Session, seat: string | null): Frame {
  const { state, paused, timers, result } = session;
  const viewer = viewerFor(game, session, seat);
  const view: unknown = game.view(state, viewer);
  return { viewer, step: state.step, paused, timers, view: freezePlain(view, 'view'), result };
}

/** Secret, like the state. What the game wants to know when it is next played, or undefined. */
export function memoryOf(game: GameDefinition, session: Session): unknown {
  const memory = game.remember?.(session.state);
  return memory === undefined ? undefined : freezePlain(memory, 'memory');
}

function isSeated(session: Session, seat: string): boolean {
  return session.players.some((player) => player.seat === seat) && !session.removed.includes(seat);
}

/** Moves the clock to "now", firing each due timer at its own deadline. */
function advance(game: GameDefinition, session: Session, now: number): Session {
  // A clock that jumped backwards counts as no time passing.
  let elapsed = session.paused || session.result ? 0 : Math.max(0, now - session.now);
  let current = session;
  for (;;) {
    const due = current.timers.reduce<RunningTimer | null>(
      (first, timer) => (first && first.remainingMs <= timer.remainingMs ? first : timer),
      null,
    );
    if (!due || due.remainingMs > elapsed) break;
    elapsed -= due.remainingMs;
    current = fire(game, pass(current, due.remainingMs), due);
  }
  return { ...pass(current, elapsed), now };
}

function pass(session: Session, ms: number): Session {
  const timers = session.timers.map((timer) => ({
    ...timer,
    remainingMs: timer.remainingMs - ms,
  }));
  return { ...session, now: session.now + ms, timers };
}

function fire(game: GameDefinition, session: Session, { id }: { id: string }): Session {
  const timers = session.timers.filter((timer) => timer.id !== id);
  return apply(game, { ...session, timers }, { type: 'timer', id });
}

function apply(game: GameDefinition, session: Session, event: GameEvent): Session {
  const random = createRandom(session.random);
  const state = game.reduce(session.state, event, { now: session.now, random });
  return settle(game, { ...session, random: random.position }, state);
}

/** Accepts a new state from the game: checks it, then works out timers and the result. */
function settle(game: GameDefinition, session: Session, state: BaseState): Session {
  freezePlain(state, 'state');
  if (typeof state?.step !== 'string') throw new Error('state.step must be a string');
  const result = checkResult(session, game.result(state));
  const timers = result ? [] : syncTimers(session.timers, game.timers(state));
  return { ...session, state, timers, result };
}

/** Starts, keeps or cancels timers to match what the game declares. */
function syncTimers(running: RunningTimer[], declared: readonly TimerSpec[]): RunningTimer[] {
  if (new Set(declared.map(({ id }) => id)).size !== declared.length) {
    throw new Error('Two timers have the same id');
  }
  return declared.map(({ id, durationMs, adjustable = false }) => {
    if (!Number.isFinite(durationMs) || durationMs <= 0) {
      throw new Error(`Timer "${id}" needs a duration above zero`);
    }
    const kept = running.find((timer) => timer.id === id);
    return { id, remainingMs: kept?.remainingMs ?? durationMs, adjustable };
  });
}

function checkResult(session: Session, raw: Result | null): Result | null {
  if (raw === null) return null;
  const result = freezePlain(ResultSchema.parse(raw), 'result');
  const seats =
    result.kind === 'ranked'
      ? result.ranks.map(({ seat }) => seat)
      : [...result.winners, ...result.losers];
  const known = session.players.map(({ seat }) => seat);
  const bonuses = result.kind === 'teams' ? Object.keys(result.bonus ?? {}) : [];
  const stranger = [...seats, ...bonuses].find((seat) => !known.includes(seat));
  if (stranger !== undefined) throw new Error(`The result names an unknown seat: ${stranger}`);
  if (new Set(seats).size !== seats.length) throw new Error('The result lists a player twice');
  const missing = known.find((seat) => isSeated(session, seat) && !seats.includes(seat));
  if (missing !== undefined) throw new Error(`The result leaves out a player: ${missing}`);
  return result;
}
