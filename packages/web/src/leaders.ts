/** The seats that wear the crown: the most party points, shared if tied. Nobody, before any are won. */
export function leadersOf(players: readonly { seat: string; points: number }[]): Set<string> {
  const most = Math.max(1, ...players.map(({ points }) => points));
  return new Set(players.filter(({ points }) => points === most).map(({ seat }) => seat));
}
