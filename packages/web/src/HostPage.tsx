import { useState } from 'react';
import {
  Awards,
  GameControls,
  GamePicker,
  PartyCommands,
  PartyList,
  PartyNotice,
  WinterSwitch,
} from './Controls.tsx';
import { Credits } from './Credits.tsx';
import { openDevice, useRoom } from './device.ts';
import { GameScreen } from './GameScreen.tsx';
import { JoinCode } from './JoinCode.tsx';
import { Shell } from './Shell.tsx';
import { Sound } from './Sound.tsx';

export function HostPage() {
  const [client] = useState(() => openDevice('host'));
  return (
    <Shell client={client}>
      <Host />
    </Shell>
  );
}

function Host() {
  const { state } = useRoom();
  const { game } = state;
  return (
    <div className="host">
      {!game && <h1 className="title">Kingdom Party</h1>}
      <main>
        {game ? (
          <>
            <GameScreen game={game} on="Display" />
            <Awards game={game} />
            <GameControls game={game} />
          </>
        ) : (
          <>
            <PartyNotice />
            <GamePicker />
          </>
        )}
      </main>
      <aside>
        <JoinCode />
        <Setup />
        <Sound />
        <WinterSwitch />
        <h2>Party</h2>
        <PartyList manage />
        <PartyCommands />
        <Credits />
      </aside>
    </div>
  );
}

/** What the person setting up may need to fix. */
function Setup() {
  const { state, library } = useRoom();
  const { phones } = state.party;
  return (
    <>
      {!library.joinUrl && (
        <p role="status" className="notice">
          There is no QR code because PUBLIC_URL is not set to a web address. Set it to this
          computer’s network address, such as http://192.168.1.20:8080, and restart the server.
        </p>
      )}
      <p role="status">
        {phones === 0
          ? 'No phone is connected yet. If the page will not load on a phone, check that it is on this network and that this computer’s firewall allows it.'
          : `${phones} ${phones === 1 ? 'phone' : 'phones'} connected`}
      </p>
      {library.problems.length > 0 && (
        <section aria-label="Games with problems">
          <h2>Games that did not load</h2>
          <ul>
            {library.problems.map(({ source, message }) => (
              <li key={source}>
                <strong>{source}</strong>: {message}
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
