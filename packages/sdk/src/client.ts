// What a game's screens import: defineClient and hooks.
import type {
  Frame,
  GameDefinition,
  Player,
  RunningTimer,
  StreamChunk,
  Viewer,
} from '@kingdom-party/engine';
import {
  createContext,
  useContext,
  useEffect,
  useState,
  useSyncExternalStore,
  type ComponentType,
} from 'react';
import type { z } from 'zod';
import type { Live, Reply } from './connection.ts';

export interface GameClient {
  /** Shown on every phone: players, players who are out, and anyone watching. */
  Player: ComponentType;
  /** Shown on the host page and on displays. */
  Display: ComponentType;
}

export function defineClient(client: GameClient): GameClient {
  return client;
}

/** What the platform supplies. Games use useGame() instead. */
export interface GameContextValue {
  frame: Frame;
  /** When the frame arrived, on this device's performance clock. */
  receivedAt: number;
  players: Player[];
  seat: string | null;
  lead: boolean;
  send(step: string, move: string, data: unknown): Promise<Reply>;
  assetBase: string;
  stream: {
    /** The number of the game now running. */
    game: number;
    subscribe(listener: () => void): () => void;
    current(): Live | null;
    send(step: string, data: unknown): Promise<Reply>;
  };
}

const GameContext = createContext<GameContextValue | null>(null);
export const GameProvider = GameContext.Provider;

function useGameContext(): GameContextValue {
  const value = useContext(GameContext);
  if (!value) throw new Error('This can only be used inside a game');
  return value;
}

export interface GameScreen<Game extends GameDefinition> {
  /** What the rules' view() returned for this device. */
  view: ReturnType<Game['view']>;
  viewer: Viewer;
  /** Everyone who has been in this game, in seat order. */
  players: Player[];
  /** This phone's player, or null on a display or for someone watching. */
  me: Player | null;
  /** Whether this phone belongs to the lead. */
  lead: boolean;
  step: string;
  paused: boolean;
  /** Makes a move in the step now on screen. Resolves to null, or to why it was refused. */
  send<Move extends keyof Game['moves'] & string>(
    move: Move,
    data: z.input<Game['moves'][Move]>,
  ): Promise<Reply>;
  /** The address of a file in the game's assets folder. */
  asset(name: string): string;
}

/** Everything a screen needs. Pass the type of the game: useGame<typeof game>(). */
export function useGame<Game extends GameDefinition>(): GameScreen<Game> {
  const { frame, players, seat, lead, send, assetBase } = useGameContext();
  const { viewer, step, paused } = frame;
  return {
    view: frame.view as ReturnType<Game['view']>,
    viewer,
    players,
    me: viewer.kind === 'public' ? null : (players.find((each) => each.seat === seat) ?? null),
    lead,
    step,
    paused,
    send: (move, data) => send(step, move, data),
    asset: (name) => assetBase + name,
  };
}

type StreamSchema<Game extends GameDefinition> = NonNullable<Game['stream']>['data'];
export interface GameStream<Game extends GameDefinition> {
  /** Everything streamed in this step so far, in order. This device's own input is there at once. */
  chunks: readonly StreamChunk<z.output<StreamSchema<Game>>>[];
  /** Resolves to null, or to why it was refused. Then it is taken out of the list again. */
  stream(data: z.input<StreamSchema<Game>>): Promise<Reply>;
}
const NOTHING: readonly StreamChunk[] = [];

/** Live input, such as a drawing in progress. Only for a game whose rules have a "stream". */
export function useStream<Game extends GameDefinition>(): GameStream<Game> {
  const { frame, stream } = useGameContext();
  const live = useSyncExternalStore(stream.subscribe, stream.current);
  const isNow = live?.game === stream.game && live.step === frame.step;
  return {
    chunks: (isNow ? live.chunks : NOTHING) as GameStream<Game>['chunks'],
    stream: (data) => stream.send(frame.step, data),
  };
}

/** The current step, or null outside a game. For shared components, which work in both. */
export function useStep(): string | null {
  return useContext(GameContext)?.frame.step ?? null;
}

/**
 * Seconds left on a timer, rounded up, or null if it is not running.
 * Without an ID, the timer that ends first.
 */
export function useSecondsLeft(id?: string): number | null {
  const { frame, receivedAt } = useGameContext();
  const { timers, paused } = frame;
  const [now, setNow] = useState(() => performance.now());
  useEffect(() => {
    if (paused || timers.length === 0) return;
    const ticking = setInterval(() => setNow(performance.now()), 200);
    return () => clearInterval(ticking);
  }, [paused, timers.length]);

  const timer = timers
    .filter((each) => id === undefined || each.id === id)
    .reduce<RunningTimer | null>(
      (first, each) => (first && first.remainingMs <= each.remainingMs ? first : each),
      null,
    );
  if (!timer) return null;
  const elapsed = paused ? 0 : Math.max(0, now - receivedAt);
  return Math.max(0, Math.ceil((timer.remainingMs - elapsed) / 1000));
}

export type { Player, Viewer } from '@kingdom-party/engine';
