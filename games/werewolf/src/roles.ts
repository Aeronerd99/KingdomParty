import type { Random } from '@kingdom-party/sdk';

export const ROLES = ['werewolf', 'villager', 'seer', 'doctor', 'hunter', 'witch'] as const;
export type Role = (typeof ROLES)[number];
export type Side = 'wolves' | 'village';
/** How many of each role. */
export type Mix = Record<Role, number>;

export const sideOf = (role: Role): Side => (role === 'werewolf' ? 'wolves' : 'village');

const NOBODY: Mix = { werewolf: 0, villager: 0, seer: 0, doctor: 0, hunter: 0, witch: 0 };

/** Fills the places that are left with villagers. */
const withVillagers = (powers: Partial<Mix>, players: number): Mix => {
  const mix = { ...NOBODY, ...powers };
  return { ...mix, villager: players - sizeOf({ ...mix, villager: 0 }) };
};
const sizeOf = (mix: Mix) => ROLES.reduce((total, role) => total + mix[role], 0);

/** The set tuned for each number of players. Above eight the pattern simply goes on. */
export function balancedMix(players: number): Mix {
  const powers: Partial<Mix> = { werewolf: 1, seer: 1, doctor: 1 };
  if (players >= 6) powers.witch = 1;
  if (players >= 8) powers.hunter = 1;
  if (players >= 6) powers.werewolf = Math.max(2, Math.floor(players / 4));
  return withVillagers(powers, players);
}

/** Whether the wolves may kill on the first night, unless the setup says otherwise. */
export const killsFirstNight = (players: number) => players !== 6 && players !== 7;

export const customMix = withVillagers;

/** Why a mix is not allowed, or null if it is. */
export function mixProblem(mix: Mix, players: number): string | null {
  if (mix.villager < 0) return `That is ${players - mix.villager} roles for ${players} players.`;
  if (mix.werewolf < 1) return 'There must be at least one werewolf.';
  if (mix.werewolf * 2 >= players) {
    return `Fewer than half the players may be werewolves, so ${mix.werewolf} is too many for ${players} players.`;
  }
  return null;
}

/** A surprise. At most one wolf in three, so that no game is lost before it begins. */
export function randomMix(players: number, random: Random): Mix {
  const mix = { ...NOBODY, werewolf: random.int(1, Math.floor(players / 3)) };
  const others = ROLES.filter((role) => role !== 'werewolf');
  for (let place = mix.werewolf; place < players; place++) mix[random.pick(others)]++;
  return mix;
}

export const listOf = (mix: Mix): Role[] =>
  ROLES.flatMap((role) => Array.from({ length: mix[role] }, () => role));
