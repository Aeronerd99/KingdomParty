// Prints how often each side wins with the Balanced role sets.
// Run it with: pnpm --filter @kingdom-party/game-werewolf balance
import { balancedMix, killsFirstNight, listOf } from '../roles.ts';
import { PLANNED, villageWins } from './balance.ts';

const GAMES = 20_000;
console.log(`${GAMES.toLocaleString('en')} games for each number of players.`);
console.log('Players act at random, except that the village votes out any wolf the Seer finds,');
console.log('the Seer checks someone new each night, and the Witch wastes no potion.\n');
console.log('Players  Village  Wolves  Plan  First night kill  Roles');
for (const [players, planned] of PLANNED) {
  const village = villageWins(players, GAMES);
  console.log(
    [
      String(players).padEnd(7),
      `${village.toFixed(1)}%`.padStart(7),
      `${(100 - village).toFixed(1)}%`.padStart(6),
      `${planned}%`.padStart(4),
      (killsFirstNight(players) ? 'yes' : 'no').padEnd(16),
      listOf(balancedMix(players)).join(', '),
    ].join('  '),
  );
}
