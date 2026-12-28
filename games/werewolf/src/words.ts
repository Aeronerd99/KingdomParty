// What the screens say about each role.
import type { Role } from './roles.ts';

export const ROLE_NAMES: Record<Role, string> = {
  werewolf: 'Werewolf',
  villager: 'Villager',
  seer: 'Seer',
  doctor: 'Doctor',
  hunter: 'Hunter',
  witch: 'Witch',
};

export const POWERS: Record<Role, string> = {
  werewolf: 'Each night, you and the other werewolves choose one victim. Don’t get caught.',
  villager: 'You have no power but your vote. Find the werewolves and vote them out.',
  seer: 'Each night, learn whether one player is a werewolf.',
  doctor:
    'Each night, protect one player from the werewolves. It may be you, but never the same player twice in a row.',
  hunter: 'When you go out, however it happens, you may take one player with you.',
  witch:
    'You have one healing potion and one poison for the whole game. Use at most one a night, and no poison on the first night.',
};
