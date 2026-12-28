import type { Client } from '@kingdom-party/sdk/connection';
import { Scene } from '@kingdom-party/ui';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { DeviceContext, useSnapshot } from './device.ts';
import { play } from './effects.ts';
import { Snow } from './Snow.tsx';

/** Shows the page once connected, and keeps the last view up while reconnecting. */
export function Shell({ client, children }: { client: Client; children: ReactNode }) {
  const { connected, state, library } = useSnapshot(client);
  const night = useNight();
  const winter = state?.party.winter;
  useTravel(state && (state.game?.number ?? null));
  return (
    <DeviceContext value={client}>
      {/* Not before the season is known, or the wrong one would flash up. */}
      {state && (
        <Scene name={winter ? 'kingdom-winter' : night ? 'kingdom-night' : 'kingdom-day'} />
      )}
      {!connected && (
        <p className="banner" role="status">
          {state ? 'Reconnecting…' : 'Looking for the kingdom…'}
        </p>
      )}
      {state && library && children}
      {/* Last, so that it falls in front of everyone standing in the scene. */}
      {winter && !state?.game && <Snow />}
    </DeviceContext>
  );
}

const isNight = () => {
  const hour = new Date().getHours();
  return hour < 6 || hour >= 18;
};
/** Whether it is night where this device is, from six to six. */
function useNight(): boolean {
  const [night, setNight] = useState(isNight);
  useEffect(() => {
    const timer = setInterval(() => setNight(isNight()), 60_000);
    return () => clearInterval(timer);
  }, []);
  return night;
}

/** Setting off for a game, and coming home again. Not when the page has only just opened. */
function useTravel(game: number | null | undefined): void {
  const last = useRef(game);
  useEffect(() => {
    if (last.current !== undefined && last.current !== game) play('travel');
    last.current = game;
  }, [game]);
}
