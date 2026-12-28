// A table for tests: seats are found by role, and a phase can be closed by hand.
import { startTestGame } from '@kingdom-party/sdk/testing';
import game, { type View } from '../index.ts';
import type { Role } from '../roles.ts';

/** Counts of each role; the villagers are whoever is left. */
export interface Cast {
  werewolves?: number;
  seers?: number;
  doctors?: number;
  hunters?: number;
  witches?: number;
}

/** What each role does in a night. Anyone not mentioned does not answer. */
interface NightPlan {
  kill?: string;
  see?: string;
  protect?: string;
  heal?: boolean;
  poison?: string;
}

export function deal(players: number, cast: Cast = {}, config: object = {}, seed = 1) {
  const custom = { seers: 0, doctors: 0, ...cast };
  const table = startTestGame({
    game,
    players,
    seed,
    config: { roleMix: 'Custom', custom, firstNightKill: 'Yes', ...config },
  });
  const all = (role: Role) => table.state.seats.filter((seat) => table.state.roles[seat] === role);
  const one = (role: Role, index = 0) => {
    const seat = all(role)[index];
    if (!seat) throw new Error(`Nobody is ${role} number ${index + 1}`);
    return seat;
  };

  const view = (seat: string | null): View => table.view(seat);
  const self = {
    ...{ all, one, view },
    move: table.move,
    frame: table.frame,
    remove: (seat: string) => table.send({ type: 'removePlayer', seat }),
    send: table.send,
    advance: table.advance,
    get state() {
      return table.state;
    },
    get result() {
      return table.session.result;
    },
    get phase() {
      return table.state.phase;
    },
    /** Lets time run out for the present phase, and for no more than that. */
    close(): void {
      const { step } = table.state;
      while (table.state.step === step && !table.session.result) {
        table.advance(Math.min(...table.session.timers.map(({ remainingMs }) => remainingMs)));
      }
    },
    /** Closes phases until this one begins. Hunters let their time run out. */
    until(phase: View['phase']): void {
      for (let turn = 0; table.state.phase !== phase; turn++) {
        if (turn > 20 || table.session.result) throw new Error(`Never reached ${phase}`);
        self.close();
      }
    },
    /** Plays the next night and stops at dawn. */
    night({ kill, see, protect, heal, poison }: NightPlan = {}): void {
      self.until('choices');
      const { step } = table.state;
      const alive = (role: Role) => all(role).filter((seat) => view(seat).turn);
      if (kill) for (const seat of alive('werewolf')) table.move(seat, 'choose', kill);
      if (see) table.move(one('seer'), 'choose', see);
      if (protect) table.move(one('doctor'), 'choose', protect);
      if (table.state.step === step) self.close();
      if (heal) table.move(one('witch'), 'respond', 'heal');
      if (poison) table.move(one('witch'), 'respond', { seat: poison });
      if (table.state.phase === 'responses') self.close();
    },
    /** Votes this player out, unanimously but for their own vote, and stops at the verdict. */
    voteOut(target: string): void {
      self.until('vote');
      const { step } = table.state;
      for (const seat of table.state.seats) {
        if (seat !== target && view(seat).turn) table.move(seat, 'vote', target);
      }
      if (table.state.step === step) self.close();
    },
    dead: () =>
      view(null)
        .players.filter(({ alive }) => !alive)
        .map(({ seat }) => seat),
  };
  return self;
}
