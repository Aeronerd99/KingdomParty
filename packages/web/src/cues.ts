import type { Cue } from '@kingdom-party/sdk';
import { simulatedPhone } from './device.ts';

/** Per tab, so that a display and a phone in one browser each play their own. */
const KEY = `kp-cues-${simulatedPhone ?? ''}`;
interface Played {
  game: number;
  ids: string[];
}
let played: Played | null = null;

function recall(): Played {
  try {
    return JSON.parse(sessionStorage.getItem(KEY) ?? '') as Played;
  } catch {
    return { game: -1, ids: [] };
  }
}

/** The cues this device has not played yet, which count as played from now on. */
export function newCues(game: number, cues: readonly Cue[]): Cue[] {
  played ??= recall();
  if (played.game !== game) played = { game, ids: [] };
  const { ids } = played;
  const fresh = cues.filter(({ id }) => !ids.includes(id));
  if (fresh.length > 0) {
    ids.push(...fresh.map(({ id }) => id));
    try {
      sessionStorage.setItem(KEY, JSON.stringify(played));
    } catch {
      // Without storage, a cue may play again after a reload.
    }
  }
  return fresh;
}
