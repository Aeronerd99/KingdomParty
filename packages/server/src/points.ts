import type { Result } from '@kingdom-party/engine';

const BY_RANK = [5, 3, 2];
const TEAM_WIN = 5;
const TAKING_PART = 1;

/** Party points per seat for a finished game. */
export function pointsFor(result: Result): Record<string, number> {
  if (result.kind === 'ranked') {
    return Object.fromEntries(
      result.ranks.map(({ seat, rank, bonus = 0 }) => [
        seat,
        (BY_RANK[rank - 1] ?? TAKING_PART) + bonus,
      ]),
    );
  }
  const { winners, losers, bonus = {} } = result;
  const award = (points: number) => (seat: string) => [seat, points + (bonus[seat] ?? 0)] as const;
  return Object.fromEntries([...winners.map(award(TEAM_WIN)), ...losers.map(award(TAKING_PART))]);
}
