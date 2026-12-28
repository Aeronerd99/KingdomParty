// Test helpers for games. Import from "@kingdom-party/sdk/testing" in tests only.
import {
  checkChunk,
  createRandom,
  dispatch,
  frameFor,
  memoryOf,
  restore,
  start,
  viewerFor,
  type Frame,
  type GameDefinition,
  type Input,
  type Player,
  type Random,
  type Session,
  type StartOptions,
  type StreamChunk,
  type Viewer,
} from '@kingdom-party/engine';

/** Seeded dice, for tests that play a bot by hand. */
export { createRandom };

type ViewOf<Game extends GameDefinition> = ReturnType<Game['view']>;
type StateOf<Game extends GameDefinition> = ReturnType<Game['setup']>;

/** Players in seats p1, p2 and so on. */
export function testPlayers(count: number): Player[] {
  return Array.from({ length: count }, (_, i) => ({
    seat: `p${i + 1}`,
    name: `Player ${i + 1}`,
    character: 'knight',
  }));
}

export interface TestGameOptions<Game extends GameDefinition> {
  game: Game;
  players: number;
  config?: unknown;
  seed?: number;
  /** What an earlier game remembered. */
  memory?: unknown;
}

/** A game driven by hand, with a clock that only moves when told to. */
export function startTestGame<Game extends GameDefinition>(options: TestGameOptions<Game>) {
  const { game, players, config = {}, seed = 1, memory } = options;
  let now = 0;
  let session = start({ game, config, players: testPlayers(players), seed, now, memory });
  let live: { step: string; chunks: StreamChunk[] } = { step: session.state.step, chunks: [] };

  /** Throws if the engine refuses the input. */
  function send(input: Input): void {
    const outcome = dispatch(game, session, input, now);
    session = outcome.session;
    const { step, chunks } = live;
    if (step !== session.state.step) {
      live = { step: session.state.step, chunks: [] };
      if (chunks.length > 0) send({ type: 'stream', step, chunks });
    }
    if (outcome.rejected) {
      throw new Error(`Refused as ${outcome.rejected}: ${JSON.stringify(input)}`);
    }
  }
  function advance(ms: number): void {
    now += ms;
    send({ type: 'tick' });
  }

  return {
    get session(): Session {
      return session;
    },
    get state(): StateOf<Game> {
      return session.state as StateOf<Game>;
    },
    /** What the next game would be given. */
    get memory(): unknown {
      return memoryOf(game, session);
    },
    send,
    /** Makes a move in the current step. */
    move(seat: string, move: keyof Game['moves'] & string, data: unknown): void {
      send({ type: 'move', seat, step: session.state.step, move, data });
    },
    /** Sends live input in the current step. The rules get it once the step ends. */
    stream(seat: string, data: unknown): void {
      const checked = checkChunk(game, session, { seat, step: session.state.step, data });
      if ('rejected' in checked) throw new Error(`Refused as ${checked.rejected}`);
      live.chunks.push(checked.chunk);
    },
    advance,
    /** Lets timers run out, with nobody acting, until the game ends. */
    runTimers(): void {
      for (let turn = 0; !session.result; turn++) {
        const wait = nextDeadline(session);
        if (wait === null || turn > MAX_TURNS) throw new Error(`Stuck in ${session.state.step}`);
        advance(wait);
      }
    },
    /** Everything a seat's device receives; null is a display. */
    frame: (seat: string | null): Frame => frameFor(game, session, seat),
    view: (seat: string | null) => frameFor(game, session, seat).view as ViewOf<Game>,
  };
}

export type Bot<Game extends GameDefinition> = (turn: {
  view: ViewOf<Game>;
  seat: string;
  step: string;
  random: Random;
}) => { move: keyof Game['moves'] & string; data: unknown } | null;

export interface CheckOptions<Game extends GameDefinition> {
  game: Game;
  /** Chooses a move from what its seat can see, or null to do nothing. */
  bot: Bot<Game>;
  /** How many games to play. Each uses its own seed, starting from "seed". */
  games: number;
  seed?: number;
  /** Defaults to the range in the manifest. */
  players?: { min: number; max: number };
  /** Used in turn. Defaults to one empty config. */
  configs?: unknown[];
  /**
   * While a step is open, nobody else may be able to tell what a player chose.
   * Return true where the rules let this viewer know.
   */
  mayShare?: (context: { state: StateOf<Game>; seat: string; viewer: Viewer }) => boolean;
  /** Makes a piece of live input, for a game with a "stream". */
  streamer?: (random: Random) => unknown;
  /** Set to false if no move ever has to stay hidden, even for a moment. */
  hasSecrets?: boolean;
}

export interface CheckReport {
  finished: number;
  /** How many times a hidden choice was compared across another viewer's view. */
  secretsChecked: number;
}

const MAX_TURNS = 10_000;

/**
 * Plays many games with bots and random interruptions. Throws, naming the seed,
 * if a game crashes, gets stuck, leaks a choice, or does not come out the same
 * when replayed and when saved and reloaded after every event.
 */
export function checkGame<Game extends GameDefinition>(options: CheckOptions<Game>): CheckReport {
  const { game, games, seed: firstSeed = 1, configs = [{}], hasSecrets = true } = options;
  const { min, max } = options.players ?? game.manifest.players;
  const report: CheckReport = { finished: 0, secretsChecked: 0 };

  for (let i = 0; i < games; i++) {
    const seed = firstSeed + i;
    // Moves to the next config only after every player count has had a turn.
    const count = min + (i % (max - min + 1));
    const config = configs[Math.floor(i / (max - min + 1)) % configs.length];
    const opening: StartOptions = { game, config, players: testPlayers(count), seed, now: 0 };
    try {
      const { session, log } = playOne(options, opening, report);
      const final = JSON.stringify(session);
      const replayed = replay(opening, log, false);
      if (JSON.stringify(replayed.session) !== final) {
        throw new Error('Replay gave a different game. Use only ctx for randomness and time');
      }
      const reloaded = replay(opening, log, true);
      if (
        JSON.stringify(reloaded.session) !== final ||
        reloaded.frames.some((frame, turn) => frame !== replayed.frames[turn])
      ) {
        throw new Error('Saving and reloading changed the game. Keep everything in the state');
      }
      report.finished++;
    } catch (cause) {
      const detail = `seed ${seed}, ${count} players, config ${JSON.stringify(config)}`;
      const message = cause instanceof Error ? cause.message : String(cause);
      throw new Error(`${game.manifest.id} (${detail}): ${message}`, { cause });
    }
  }
  if (hasSecrets && report.secretsChecked === 0) {
    throw new Error(
      `${game.manifest.id}: no hidden choice could be compared. Make the bot vary its choices, ` +
        'or set hasSecrets to false if every move is public',
    );
  }
  return report;
}

type Log = { input: Input; now: number }[];

function playOne<Game extends GameDefinition>(
  { game, bot, mayShare, streamer }: CheckOptions<Game>,
  opening: StartOptions,
  report: CheckReport,
): { session: Session; log: Log } {
  // Separate dice, so bots do not disturb the game's own.
  const random = createRandom(opening.seed ^ 0x5bd1e995);
  const log: Log = [];
  let now = 0;
  let session = start(opening);
  /** Players whose phones are asleep: still seated, but doing nothing. */
  const asleep = new Set<string>();

  let live: { step: string; chunks: StreamChunk[] } = { step: session.state.step, chunks: [] };

  function send(input: Input) {
    const outcome = dispatch(game, session, input, now);
    log.push({ input, now });
    session = outcome.session;
    const { step, chunks } = live;
    if (step !== session.state.step) {
      live = { step: session.state.step, chunks: [] };
      if (chunks.length > 0) send({ type: 'stream', step, chunks });
    }
    if (input.type === 'playerAway') asleep.add(input.seat);
    if (input.type === 'playerBack') asleep.delete(input.seat);
    return outcome.rejected;
  }

  // In one game out of five somebody is away from the start.
  if (opening.seed % 5 === 0) {
    send({ type: 'playerAway', seat: random.pick(opening.players).seat });
  }

  for (let turn = 0; !session.result; turn++) {
    if (turn > MAX_TURNS) throw new Error(`Stuck: still in ${session.state.step} after many turns`);
    now += random.int(0, 200);
    send({ type: 'tick' });
    if (random.next() < 0.1) for (const input of interruption(session, random)) send(input);
    if (session.result) break;

    if (streamer) {
      const { step } = session.state;
      for (const seat of game.stream?.from(session.state) ?? []) {
        const checked = checkChunk(game, session, { seat, step, data: streamer(random) });
        if ('rejected' in checked) throw new Error(`Live input was refused: ${checked.rejected}`);
        live.chunks.push(checked.chunk);
      }
    }

    const wait = nextDeadline(session);
    const idle = wait !== null && random.next() < 0.03;
    const choice = idle ? null : chooseMove(game, session, bot, random, asleep);
    if (choice) {
      report.secretsChecked += checkSecret(game, session, choice, now, mayShare);
      const rejected = send(choice.input);
      if (rejected) throw new Error(`A bot's move was refused: ${rejected}`);
    } else if (wait !== null) {
      now += wait;
      send({ type: 'tick' });
    } else {
      const who = asleep.size > 0 ? 'nobody who is awake' : 'no bot';
      throw new Error(`Stuck in ${session.state.step}: ${who} will move and no timer is running`);
    }
  }
  return { session, log };
}

function nextDeadline(session: Session): number | null {
  if (session.timers.length === 0) return null;
  return Math.min(...session.timers.map((timer) => timer.remainingMs));
}

type MoveInput = Extract<Input, { type: 'move' }>;
interface Choice {
  input: MoveInput;
  /** A different move from the same position, if the bot came up with one. */
  alternative: MoveInput | null;
}

function chooseMove<Game extends GameDefinition>(
  game: Game,
  session: Session,
  bot: Bot<Game>,
  random: Random,
  asleep: ReadonlySet<string>,
): Choice | null {
  const { step } = session.state;
  for (const { seat } of random.shuffle(session.players)) {
    if (asleep.has(seat) || viewerFor(game, session, seat).kind !== 'player') continue;
    const view = frameFor(game, session, seat).view as ViewOf<Game>;
    const ask = (): MoveInput | null => {
      const answer = bot({ view, seat, step, random });
      return answer && { type: 'move', seat, step, ...answer };
    };
    const input = ask();
    if (!input) continue;
    for (let attempt = 0; attempt < 5; attempt++) {
      const other = ask();
      if (other && JSON.stringify(other) !== JSON.stringify(input)) {
        return { input, alternative: other };
      }
    }
    return { input, alternative: null };
  }
  return null;
}

/**
 * Makes two different choices from the same position. If anybody else's device
 * receives something different, that choice has leaked.
 */
function checkSecret<Game extends GameDefinition>(
  game: Game,
  before: Session,
  { input, alternative }: Choice,
  now: number,
  mayShare: CheckOptions<Game>['mayShare'],
): number {
  if (!alternative) return 0;
  const one = dispatch(game, before, input, now);
  const two = dispatch(game, before, alternative, now);
  if (one.rejected || two.rejected) return 0;
  // A choice that ends the step or the game may be revealed.
  if (one.session.result || two.session.result) return 0;
  const { step } = before.state;
  if (one.session.state.step !== step || two.session.state.step !== step) return 0;

  let checked = 0;
  for (const seat of [null, ...before.players.map((player) => player.seat)]) {
    if (seat === input.seat) continue;
    const viewer = viewerFor(game, before, seat);
    if (mayShare?.({ state: before.state as StateOf<Game>, seat: input.seat, viewer })) continue;
    checked++;
    const [first, second] = [one, two].map((outcome) =>
      JSON.stringify(frameFor(game, outcome.session, seat)),
    );
    if (first !== second) {
      throw new Error(
        `Leak in ${step}: ${seat ?? 'the display'} can tell what ${input.seat} chose`,
      );
    }
  }
  return checked;
}

/** Something a real evening would throw at the game. The engine may refuse it. */
function interruption(session: Session, random: Random): Input[] {
  const seated = session.players.filter(({ seat }) => !session.removed.includes(seat));
  const { seat } = random.pick(seated);
  const kind = random.int(1, 7);
  if (kind === 1) return [{ type: 'pause' }, { type: 'resume' }];
  if (kind === 2) return [{ type: 'playerAway', seat }];
  if (kind === 3) return [{ type: 'playerBack', seat }];
  if (kind === 4) return [{ type: 'move', seat, step: 'a step long gone', move: '', data: null }];
  if (kind === 5) {
    // At most one player leaves per game.
    return session.removed.length === 0 && seated.length > 1
      ? [{ type: 'removePlayer', seat }]
      : [];
  }
  if (kind === 6) {
    // Refused unless the game allows late joiners and has room.
    return [{ type: 'addPlayer', player: { seat: 'late', name: 'Late', character: 'elf' } }];
  }
  if (session.timers.length === 0) return [];
  const { step } = session.state;
  const { id } = random.pick(session.timers);
  return [
    random.next() < 0.5
      ? { type: 'skipTimer', step, id }
      : { type: 'extendTimer', step, id, ms: 5000 },
  ];
}

/**
 * Runs a log again, noting what every device receives. With "reload", each input
 * happens as if the server had just restarted.
 */
function replay(opening: StartOptions, log: Log, reload: boolean) {
  const { game } = opening;
  let session = start(opening);
  const frames: string[] = [];
  for (const { input, now } of log) {
    if (reload) {
      // Starting another game overwrites anything the game keeps outside its state.
      start({ ...opening, seed: opening.seed + 1 });
      const wasPaused = session.paused;
      session = restore(game, JSON.parse(JSON.stringify(session)), session.now);
      if (!wasPaused) session = dispatch(game, session, { type: 'resume' }, session.now).session;
    }
    session = dispatch(game, session, input, now).session;
    const viewers = [null, ...session.players.map((player) => player.seat)];
    frames.push(JSON.stringify(viewers.map((seat) => frameFor(game, session, seat))));
  }
  return { session, frames };
}
