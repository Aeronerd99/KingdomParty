import type { Player, Session } from '@kingdom-party/engine';
import type { Notice } from '@kingdom-party/sdk/protocol';

export interface Member extends Player {
  /** Secret: proves a browser owns this seat. */
  token: string;
  code: string;
  points: number;
  away: boolean;
}

/** Everything that survives a restart. Plain JSON, saved whole. */
export interface Party {
  format: 1;
  nextSeat: number;
  members: Member[];
  lead: string | null;
  /** How many games have been started. Numbers the current one. */
  gamesStarted: number;
  game: { session: Session; awarded: Record<string, number> | null } | null;
  notice: Notice | null;
  /** The config each game was last started with, by game. Outlasts the party itself. */
  settings: Record<string, unknown>;
  /** Secret: what each game remembers of the times it was played. Outlasts the party itself. */
  memories: Record<string, unknown>;
  /** Whether it is winter in the lobby. Outlasts the party itself. */
  winter: boolean;
}

export const emptyParty = (): Party => ({
  format: 1,
  nextSeat: 1,
  members: [],
  lead: null,
  gamesStarted: 0,
  game: null,
  notice: null,
  settings: {},
  memories: {},
  winter: false,
});
