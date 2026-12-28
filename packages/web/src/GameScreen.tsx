import type { Cue } from '@kingdom-party/sdk';
import { GameProvider, type GameClient } from '@kingdom-party/sdk/client';
import { Scene } from '@kingdom-party/ui';
import { Component, use, Suspense, useEffect, useState, type ReactNode } from 'react';
import { newCues } from './cues.ts';
import { findGame, gameName, useClient, useRoom, type RunningGame } from './device.ts';
import { play } from './effects.ts';
import { playSound } from './sound.ts';
import { Voice } from './Voice.tsx';

const loaded = new Map<string, Promise<GameClient>>();
const RETRY_AFTER_MS = [500, 1500, 3000];
let attempts = 0;

/** Loads a game's screens once. The address changes when the screens do. */
function loadClient(url: string): Promise<GameClient> {
  let client = loaded.get(url);
  if (!client) {
    client = fetchClient(url);
    // Lets "Try again" start over.
    client.catch(() => loaded.delete(url));
    loaded.set(url, client);
  }
  return client;
}

async function fetchClient(url: string): Promise<GameClient> {
  let module: { default?: Partial<GameClient> } | undefined;
  for (let tries = 0; !module; tries++) {
    try {
      // Browsers remember a failed address, so every further attempt needs a new one.
      const address = attempts === 0 ? url : `${url}?attempt=${attempts}`;
      module = (await import(/* @vite-ignore */ address)) as { default?: Partial<GameClient> };
    } catch (error) {
      attempts++;
      const wait = RETRY_AFTER_MS[tries];
      if (wait === undefined) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
  const { Player, Display } = module.default ?? {};
  if (!Player || !Display) {
    throw new Error('client.tsx must export default defineClient({ Player, Display })');
  }
  return { Player, Display };
}

interface GameScreenProps {
  game: RunningGame;
  on: keyof GameClient;
}
/** One device's part of the game now running. Nothing a game does here can break the page. */
export function GameScreen({ game, on }: GameScreenProps) {
  return (
    <Guard key={game.number}>
      <Screen game={game} on={on} />
    </Guard>
  );
}

function Screen({ game, on }: GameScreenProps) {
  const { state, library, receivedAt, send } = useRoom();
  const client = useClient();
  const { client: url, theme } = findGame(library.games, game.id) ?? {};
  useEffects(game);
  if (!url) return <NoScreens game={game} />;
  return (
    <GameProvider
      value={{
        frame: game.frame,
        receivedAt,
        players: game.players,
        seat: state.you.seat,
        lead: state.you.lead,
        send: (step, move, data) => send({ type: 'move', step, move, data }),
        assetBase: url.replace(/client\.js$/, 'assets/'),
        stream: {
          game: game.number,
          subscribe: client.subscribeLive,
          current: () => client.live,
          send: (step, data) => client.stream(game.number, step, data),
        },
      }}
    >
      {/* First, so that a scene chosen by the game itself wins. */}
      <Scene name={theme ?? 'castle-hall'} />
      <Suspense fallback={<p>Loading {gameName(library.games, game.id)}…</p>}>
        <Loaded url={url} on={on} />
      </Suspense>
      {/* On a shared screen or the lead's phone, so that only a few devices offer it. */}
      {(on === 'Display' || state.you.lead) && <Voice cues={cuesOf(game)} />}
    </GameProvider>
  );
}

function Loaded({ url, on }: { url: string; on: keyof GameClient }) {
  const Shown = use(loadClient(url))[on];
  return <Shown />;
}

/** Plays each effect and sound once on this device. */
function useEffects({ number, frame }: RunningGame): void {
  useEffect(() => {
    for (const cue of newCues(number, cuesOf({ frame }))) {
      if (cue.kind === 'effect') play(cue.name);
      if (cue.kind === 'sound') playSound(cue.name);
    }
  }, [number, frame]);
}

/** Games are not checked for this, so anything may be here. */
function cuesOf({ frame }: Pick<RunningGame, 'frame'>): Cue[] {
  const cues = (frame.view as { cues?: unknown } | null)?.cues;
  if (!Array.isArray(cues)) return [];
  return (cues as (Partial<Cue> | null)[]).filter(
    (cue): cue is Cue => typeof cue?.id === 'string' && typeof cue.kind === 'string',
  );
}

/** A game without screens still shows what it knows, which helps while writing one. */
function NoScreens({ game }: { game: RunningGame }) {
  return (
    <>
      <p>This game has no screens yet. This device sees:</p>
      <pre>{JSON.stringify(game.frame.view, null, 2)}</pre>
    </>
  );
}

/** Keeps a broken screen from taking down the page around it. */
class Guard extends Component<{ children: ReactNode }, { error: unknown }> {
  override state = { error: null as unknown };
  static getDerivedStateFromError(error: unknown) {
    return { error };
  }
  override render() {
    const { error } = this.state;
    if (error === null) return this.props.children;
    return <Broken error={error} retry={() => this.setState({ error: null })} />;
  }
}

function Broken({ error, retry }: { error: unknown; retry: () => void }) {
  const [shown] = useState(() => (error instanceof Error ? error.message : String(error)));
  return (
    <section role="alert">
      <h2>This screen stopped working</h2>
      <p>The game itself is still running.</p>
      <pre>{shown}</pre>
      <button type="button" className="kp-button" onClick={retry}>
        Try again
      </button>
    </section>
  );
}
