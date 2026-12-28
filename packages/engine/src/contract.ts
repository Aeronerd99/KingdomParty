import { z } from 'zod';
import type { Random } from './random.ts';

export const ManifestSchema = z.strictObject({
  id: z.string().regex(/^[a-z][a-z0-9]*(-[a-z0-9]+)*$/, 'Use lower-case words joined by hyphens'),
  /** For the screen. Made from the id if left out: "my-game" is shown as "My Game". */
  name: z.string().min(1).max(40).optional(),
  version: z.string().regex(/^\d+\.\d+\.\d+$/, 'Use a version like 1.0.0'),
  /** The SDK versions the game works with, such as ^0.1.0. */
  sdk: z.string().min(1),
  players: z
    .strictObject({ min: z.int().min(1), max: z.int().min(1) })
    .refine(({ min, max }) => min <= max, 'min must not be above max'),
  display: z.enum(['required', 'optional', 'none']),
  lateJoin: z.enum(['watch', 'allow']).default('watch'),
  theme: z.string().min(1),
  summary: z.string().min(1),
  minutes: z.number().positive(),
});
export type ManifestInput = z.input<typeof ManifestSchema>;
export type Manifest = z.output<typeof ManifestSchema>;

export interface Player {
  seat: string;
  name: string;
  character: string;
}

const Bonus = z.number().min(0).max(2);
export const ResultSchema = z.discriminatedUnion('kind', [
  z.strictObject({
    kind: z.literal('ranked'),
    ranks: z.array(
      z.strictObject({ seat: z.string(), rank: z.int().min(1), bonus: Bonus.optional() }),
    ),
  }),
  z.strictObject({
    kind: z.literal('teams'),
    winners: z.array(z.string()),
    losers: z.array(z.string()),
    bonus: z.record(z.string(), Bonus).optional(),
  }),
]);
export type Result = z.infer<typeof ResultSchema>;

export type Viewer =
  { kind: 'public' } | { kind: 'player'; seat: string } | { kind: 'out'; seat: string };

/** A one-shot moment, listed in the view as "cues". Each device plays a cue ID once. */
export type Cue =
  | { id: string; kind: 'narration'; text: string }
  | { id: string; kind: 'sound'; name: string }
  | { id: string; kind: 'effect'; name: string };

export interface TimerSpec {
  id: string;
  durationMs: number;
  /** Whether the lead or host may extend or skip it. */
  adjustable?: boolean;
}

export interface Context {
  /** Milliseconds, supplied by the engine. */
  readonly now: number;
  readonly random: Random;
}

/** Every state names the step it is in; moves made in another step are refused. */
export interface BaseState {
  step: string;
}

export type MoveSchemas = Record<string, z.ZodType>;

export type Command =
  { name: 'removePlayer'; seat: string } | { name: 'addPlayer'; player: Player };

export type MoveEvent<Moves extends MoveSchemas> = {
  [Name in keyof Moves & string]: {
    type: 'move';
    seat: string;
    move: Name;
    data: z.output<Moves[Name]>;
  };
}[keyof Moves & string];

/** One piece of something live, such as part of a pen stroke. */
export interface StreamChunk<Data = unknown> {
  seat: string;
  data: Data;
}

export type GameEvent<
  Moves extends MoveSchemas = MoveSchemas,
  Stream extends z.ZodType = z.ZodType,
> =
  | MoveEvent<Moves>
  | { type: 'timer'; id: string }
  | { type: 'command'; command: Command }
  /** Everything streamed in a step, once that step is over. */
  | { type: 'stream'; step: string; chunks: readonly StreamChunk<z.output<Stream>>[] }
  | { type: 'playerAway'; seat: string }
  | { type: 'playerBack'; seat: string };

/* The defaults are "any" because the engine runs games whose types it cannot know. */
/* eslint-disable @typescript-eslint/no-explicit-any */
export interface GameDefinition<
  State extends BaseState = any,
  View extends object = any,
  Config extends z.ZodType = any,
  Moves extends MoveSchemas = any,
  Stream extends z.ZodType = any,
> {
  /* eslint-enable @typescript-eslint/no-explicit-any */
  manifest: Manifest;
  config: Config;
  moves: Moves;
  /**
   * Live input that every device sees at once, without passing through the rules.
   * "from" lists the seats that may send it just now.
   */
  stream?: { data: Stream; from(state: State): readonly string[] };
  /** Why these settings cannot be played by this many people, or null if they can. */
  setupProblem?(config: z.output<Config>, players: number): string | null;
  /** "memory" is what remember() last returned, or undefined. It may be from an older version. */
  setup(
    ctx: Context,
    config: z.output<Config>,
    players: readonly Player[],
    memory?: unknown,
  ): State;
  reduce(state: State, event: GameEvent<Moves, Stream>, ctx: Context): State;
  timers(state: State): readonly TimerSpec[];
  /** Seats that are out: they cannot move, and view() sees them as "out". */
  out?(state: State): readonly string[];
  view(state: State, viewer: Viewer): View;
  result(state: State): Result | null;
  /** What the next game should know about this one, such as the questions already used. */
  remember?(state: State): unknown;
}
