import type { CharacterId } from '@kingdom-party/sdk/protocol';
import { Button, Character, TextEntry } from '@kingdom-party/ui';
import { useEffect, useRef, useState } from 'react';
import {
  Awards,
  GameControls,
  GamePicker,
  PartyList,
  PartyNotice,
  useAction,
} from './Controls.tsx';
import { Credits } from './Credits.tsx';
import { openDevice, simulatedPhone, useRoom } from './device.ts';
import { GameScreen } from './GameScreen.tsx';
import { leadersOf } from './leaders.ts';
import { Shell } from './Shell.tsx';
import { Sound } from './Sound.tsx';

export function PlayerPage() {
  const [client] = useState(() => openDevice('player'));
  return (
    <Shell client={client}>
      <Player />
    </Shell>
  );
}

function Player() {
  const { state } = useRoom();
  const { you, party, game } = state;
  const me = party.players.find(({ seat }) => seat === you.seat);
  if (!me) return <Join />;
  return (
    <>
      <header className="me">
        <Character player={{ ...me, crowned: leadersOf(party.players).has(me.seat) }} />
        <span>
          {me.points} {me.points === 1 ? 'point' : 'points'}
        </span>
      </header>
      <main>
        {game ? (
          <>
            {!game.playing && <p>You are watching this one and can play the next.</p>}
            <GameScreen game={game} on="Player" />
            <Awards game={game} />
            {you.lead && <GameControls game={game} />}
          </>
        ) : (
          <>
            <PartyNotice />
            {you.lead ? <GamePicker /> : <p>Waiting for the next game to start.</p>}
            <h2>Party</h2>
            <PartyList manage={you.lead} />
            <Credits />
          </>
        )}
        {you.lead && <Sound />}
      </main>
    </>
  );
}

function Join() {
  const { state } = useRoom();
  const { act, problem } = useAction();
  const { characters, players } = state.party;
  const taken = new Set(players.map(({ character }) => character));
  const free =
    taken.size < characters.length ? characters.filter((c) => !taken.has(c)) : characters;
  const [picked, setPicked] = useState<CharacterId | null>(null);
  const [moving, setMoving] = useState(false);
  // Someone else may take the character while this player is typing.
  const character = picked && free.includes(picked) ? picked : null;
  useSimulatedJoin(free);

  if (moving) {
    return (
      <main>
        <h1>Move to this phone</h1>
        <TextEntry
          label="Four-letter code from the host page"
          maxLength={4}
          submitLabel="Move"
          onSubmit={(code) => void act({ type: 'claim', code })}
        />
        {problem}
        <Button onClick={() => setMoving(false)}>Back</Button>
      </main>
    );
  }
  return (
    <>
      <h1 className="title">Kingdom Party</h1>
      <main>
        <h2>Pick a character</h2>
        <div className="kp-choices cast" role="group" aria-label="Characters">
          {free.map((name) => (
            <button
              key={name}
              type="button"
              className="kp-choice"
              aria-pressed={name === character}
              onClick={() => setPicked(name)}
            >
              <Character
                player={{ character: name, name: name[0]!.toUpperCase() + name.slice(1) }}
              />
              {name === character && ' ✓'}
            </button>
          ))}
        </div>
        <TextEntry
          label="Your name"
          maxLength={20}
          submitLabel={character ? 'Join' : 'Pick a character first'}
          onSubmit={(name) => {
            if (character) void act({ type: 'join', name, character });
          }}
        />
        {problem}
        <Button onClick={() => setMoving(true)}>I was playing on another phone</Button>
        <section aria-labelledby="not-playing">
          <h2 id="not-playing">Not playing on this device?</h2>
          <p>Run the party from it, or use it as the big screen that everyone watches.</p>
          <Button onClick={() => location.assign('/host')}>Host controls</Button>{' '}
          <Button onClick={() => location.assign('/display')}>Shared display</Button>
        </section>
      </main>
    </>
  );
}

/** Simulated phones take a seat by themselves, so testing can start at once. */
function useSimulatedJoin(free: readonly CharacterId[]): void {
  const { state, send } = useRoom();
  const joined = useRef(false);
  const { characters } = state.party;
  useEffect(() => {
    if (!simulatedPhone || joined.current) return;
    joined.current = true;
    const character = characters[(Number(simulatedPhone) - 1) % characters.length];
    if (!character || !free.includes(character)) return;
    void send({ type: 'join', name: `Phone ${simulatedPhone}`, character });
  }, [characters, free, send]);
}
