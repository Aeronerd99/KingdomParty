import { Client, type Snapshot } from '@kingdom-party/sdk/connection';
import type {
  ClientMessage,
  LibraryGame,
  Refusal,
  StateMessage,
} from '@kingdom-party/sdk/protocol';
import { createContext, useContext, useSyncExternalStore } from 'react';

/** Set on simulated phones, which share one browser but must not share a seat. */
export const simulatedPhone = new URLSearchParams(location.search).get('phone');
const TOKEN_KEY = simulatedPhone ? `kp-token-${simulatedPhone}` : 'kp-token';

/** Some private windows refuse storage. Those players only lose their seat on reload. */
export const storage = {
  get(key: string): string | null {
    try {
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  },
  set(key: string, value: string): void {
    try {
      localStorage.setItem(key, value);
    } catch {
      // Nothing to do.
    }
  },
};

export function openDevice(role: 'host' | 'display' | 'player'): Client {
  const url = `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}/ws`;
  const token = storage.get(TOKEN_KEY);
  const hello = role === 'player' ? { role, ...(token && { token }) } : { role };
  const client = new Client(url, hello, (newToken) => storage.set(TOKEN_KEY, newToken));
  // This page's code would not match games made for the newer pages.
  let build: string | undefined;
  client.subscribe(() => {
    const latest = client.snapshot.library?.build;
    build ??= latest;
    if (latest !== build) location.reload();
  });
  const wake = () => {
    if (document.visibilityState === 'visible') client.wake();
  };
  document.addEventListener('visibilitychange', wake);
  window.addEventListener('pageshow', wake);
  window.addEventListener('online', wake);
  return client;
}

export const DeviceContext = createContext<Client | null>(null);

export function useClient(): Client {
  const client = useContext(DeviceContext);
  if (!client) throw new Error('No device');
  return client;
}

export function useSnapshot(client: Client): Snapshot {
  return useSyncExternalStore(client.subscribe, () => client.snapshot);
}

/** The view and library, for components shown only once both have arrived. */
export function useRoom() {
  const client = useClient();
  const { state, library, receivedAt } = useSnapshot(client);
  if (!state || !library) throw new Error('Not connected yet');
  return {
    state,
    library,
    receivedAt,
    send: (message: ClientMessage) => client.send(message),
    ask: (message: ClientMessage) => client.ask(message),
  };
}

/** "court-of-wits" becomes "Court of Wits". */
const nameFromId = (id: string) =>
  id
    .split('-')
    .map((word, i) =>
      i > 0 && /^(a|an|and|in|of|or|the|to)$/.test(word)
        ? word
        : word.charAt(0).toUpperCase() + word.slice(1),
    )
    .join(' ');

/** What a game calls itself, or else a name made from its id. */
export const gameName = (games: readonly LibraryGame[], id: string) =>
  games.find((game) => game.id === id)?.name ?? nameFromId(id);

export const findGame = (games: LibraryGame[], id: string) => games.find((game) => game.id === id);

export const playersIn = ({ min, max }: LibraryGame['players']) =>
  min === max ? `${min} players` : `${min}–${max} players`;

export type RunningGame = NonNullable<StateMessage['game']>;

const REASONS: Partial<Record<Refusal | 'disconnected', string>> = {
  disconnected: 'Not connected. Try again in a moment.',
  'name-taken': 'Someone already has that name.',
  'character-taken': 'Someone just took that character. Pick another.',
  'unknown-code': 'That code does not match a player. Check it on the host page.',
  'player-count': 'This game cannot be played with this many players.',
  'needs-display': 'This game needs a shared screen. Open /display on a TV or laptop.',
  'invalid-config': 'The game does not accept these settings.',
  'game-running': 'A game is already running.',
  'game-failed': 'The game ran into a problem and was ended.',
  paused: 'The game is paused.',
  'not-allowed': 'This device may not do that.',
};
export const explain = (reason: Refusal | 'disconnected') =>
  REASONS[reason] ?? 'That did not work. Try again.';
