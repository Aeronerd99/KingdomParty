// What a game's rules import. Safe to load in Node: no React here.
import {
  ManifestSchema,
  type BaseState,
  type GameDefinition,
  type ManifestInput,
  type MoveSchemas,
} from '@kingdom-party/engine';
import type { z } from 'zod';

/** Checks the manifest and gives the game its types. */
export function defineGame<
  State extends BaseState,
  View extends object,
  Config extends z.ZodType,
  Moves extends MoveSchemas,
  Stream extends z.ZodType,
>(
  game: Omit<GameDefinition<State, View, Config, Moves, Stream>, 'manifest'> & {
    manifest: ManifestInput;
  },
): GameDefinition<State, View, Config, Moves, Stream> {
  return { ...game, manifest: ManifestSchema.parse(game.manifest) };
}

export type {
  Command,
  Context,
  Cue,
  GameDefinition,
  GameEvent,
  Manifest,
  Player,
  Random,
  Result,
  StreamChunk,
  TimerSpec,
  Viewer,
} from '@kingdom-party/engine';
export { z } from 'zod';
