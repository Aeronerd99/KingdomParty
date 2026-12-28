import { useState } from 'react';
import { Arrivals } from './Arrivals.tsx';
import { Awards, PartyList, PartyNotice } from './Controls.tsx';
import { openDevice, useRoom } from './device.ts';
import { GameScreen } from './GameScreen.tsx';
import { JoinCode } from './JoinCode.tsx';
import { Shell } from './Shell.tsx';
import { Sound } from './Sound.tsx';

/** The shared screen: public view only, and nothing to press but the sound and voice. */
export function DisplayPage() {
  const [client] = useState(() => openDevice('display'));
  return (
    <Shell client={client}>
      <Display />
      <Sound />
    </Shell>
  );
}

function Display() {
  const { game } = useRoom().state;
  if (game) {
    return (
      <main className="display">
        <GameScreen game={game} on="Display" />
        <Awards game={game} />
      </main>
    );
  }
  return (
    <>
      <h1 className="title">Kingdom Party</h1>
      <main className="display lobby">
        <PartyNotice />
        <JoinCode />
        <PartyList />
        <Arrivals />
      </main>
    </>
  );
}
