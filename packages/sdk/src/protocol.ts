// Messages between the server and every device. For platform code, not games.
// Described in docs/PROTOCOL.md; keep the two in step.
import type { Frame, Manifest, Player, Rejection, StreamChunk } from '@kingdom-party/engine';
import { z } from 'zod';

export const CHARACTERS = [
  'knight',
  'mage',
  'bard',
  'rogue',
  'blacksmith',
  'jester',
  'squire',
  'monk',
  'orc',
  'elf',
  'assassin',
  'dwarf',
  'goblin',
  'vampire',
  'alchemist',
] as const;
export type CharacterId = (typeof CHARACTERS)[number];

/** Devices send something at least this often, or the server counts them as gone. */
export const PING_EVERY_MS = 5_000;
export const AWAY_AFTER_MS = 15_000;

const Seat = z.string().min(1).max(20);
const Step = z.string().max(200);
const TimerId = z.string().min(1).max(200);

const messages = [
  z.object({ type: z.literal('hello'), role: z.enum(['host', 'display']) }),
  z.object({
    type: z.literal('hello'),
    role: z.literal('player'),
    token: z.string().max(100).optional(),
  }),
  z.object({ type: z.literal('ping') }),
  z.object({
    type: z.literal('join'),
    name: z.string().trim().min(1).max(20),
    character: z.enum(CHARACTERS),
  }),
  z.object({
    type: z.literal('claim'),
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z]{4}$/),
  }),
  z.object({
    type: z.literal('move'),
    step: Step,
    move: z.string().max(100),
    data: z.unknown(),
  }),
  // Live input, passed on at once and never saved.
  z.object({ type: z.literal('stream'), step: Step, data: z.unknown() }),
  // Session controls: the host, and the lead except where noted.
  z.object({ type: z.literal('startGame'), game: z.string().max(100), config: z.unknown() }),
  z.object({ type: z.literal('endGame'), number: z.int() }),
  z.object({ type: z.literal('pause') }),
  z.object({ type: z.literal('resume') }),
  z.object({ type: z.literal('skipTimer'), step: Step, id: TimerId }),
  z.object({
    type: z.literal('extendTimer'),
    step: Step,
    id: TimerId,
    ms: z.number().positive().max(3_600_000),
  }),
  z.object({ type: z.literal('removePlayer'), seat: Seat }),
  z.object({ type: z.literal('passLead'), seat: Seat }),
  // Host only.
  z.object({ type: z.literal('resetScores') }),
  z.object({ type: z.literal('newParty') }),
  z.object({ type: z.literal('setWinter'), on: z.boolean() }),
] as const;

export const ClientMessageSchema = z.union(messages);
export type ClientMessage = z.input<typeof ClientMessageSchema>;

/** A message may carry a number; the reply repeats it. */
export const EnvelopeSchema = z.object({ ref: z.int().optional() });

export type Refusal =
  | Rejection
  | 'invalid-message'
  | 'character-taken'
  | 'name-taken'
  | 'unknown-code'
  | 'unknown-game'
  | 'invalid-config'
  | 'setup-problem'
  | 'player-count'
  | 'needs-display'
  | 'game-running'
  | 'no-game'
  | 'wrong-game'
  | 'stream-full'
  | 'game-failed';

export type Notice = { kind: 'game-failed' | 'game-not-resumed'; game: string };

export interface PartyPlayer extends Player {
  points: number;
  away: boolean;
  lead: boolean;
  /** For moving to another phone. Sent to the host only. */
  code?: string;
}

/** Everything a device needs to draw its page. Always complete, never a difference. */
export interface StateMessage {
  type: 'state';
  you: { role: 'host' | 'display' | 'player'; seat: string | null; lead: boolean };
  party: {
    players: PartyPlayer[];
    characters: readonly CharacterId[];
    notice: Notice | null;
    phones: number;
    /** Whether it is winter in the lobby. */
    winter: boolean;
    /** What each game was last started with, by game. Sent to the host and the lead only. */
    settings?: Record<string, unknown>;
  };
  game: {
    id: string;
    /** Different for every game played. endGame repeats it, so a late tap cannot end the next. */
    number: number;
    theme: string;
    /** Everyone who has been in this game, including players since removed. */
    players: Player[];
    /** Whether this device's player is in the game rather than watching. */
    playing: boolean;
    frame: Frame;
    /** Party points per seat, once the game is over. */
    awarded: Record<string, number> | null;
  } | null;
}

export interface LibraryGame extends Pick<
  Manifest,
  'id' | 'name' | 'summary' | 'minutes' | 'players' | 'display' | 'theme'
> {
  /** Where its screens are, or null if it has none. */
  client: string | null;
  /** Its picture for the list of games, from assets/icon.svg. */
  icon: string | null;
  /** JSON Schema of the config, for the setup form. */
  config: unknown;
}

/** What cannot change until the server restarts. Sent once, after "hello". */
export interface LibraryMessage {
  type: 'library';
  games: LibraryGame[];
  /** Games that could not be loaded. Sent to the host only. */
  problems: { source: string; message: string }[];
  /** The address in the QR code, or null if PUBLIC_URL is not set. */
  joinUrl: string | null;
  /** Changes when the pages do. A page that sees it change should reload. */
  build: string;
}

/** Live input from this step of this game. */
export interface StreamMessage {
  type: 'stream';
  /** From game.number and game.frame.step. */
  game: number;
  step: string;
  chunks: readonly StreamChunk[];
  /** Whether these are all there are, rather than more. */
  all: boolean;
  /** Set for the device that sent it: the number its message carried. */
  ref?: number;
}

export type ServerMessage =
  | LibraryMessage
  | StreamMessage
  | StateMessage
  | { type: 'welcome'; seat: string; token: string }
  | { type: 'pong' }
  | { type: 'ok'; ref: number | null }
  | { type: 'refused'; ref: number | null; reason: Refusal; detail?: string };
