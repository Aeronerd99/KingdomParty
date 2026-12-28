import type { ClientMessage } from '@kingdom-party/sdk/protocol';
import { Button, Character, Lineup } from '@kingdom-party/ui';
import { useState } from 'react';
import { explain, findGame, gameName, playersIn, useRoom, type RunningGame } from './device.ts';
import { leadersOf } from './leaders.ts';
import { SetupForm } from './SetupForm.tsx';

/** Sends a message and remembers why it was refused, if it was. */
export function useAction() {
  const { ask } = useRoom();
  const [problem, setProblem] = useState<string | null>(null);
  const act = async (message: ClientMessage) => {
    const { reason, detail } = await ask(message);
    setProblem(reason ? (detail ?? explain(reason)) : null);
    return reason === null;
  };
  return { act, problem: problem && <p role="alert">{problem}</p> };
}

/** Asks once more before doing something that cannot be undone. */
export function Confirm({
  label,
  question,
  onConfirm,
}: {
  label: string;
  question: string;
  onConfirm: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (!asking) return <Button onClick={() => setAsking(true)}>{label}</Button>;
  return (
    <span className="confirm" role="group" aria-label={question}>
      {question}
      <Button
        look="danger"
        onClick={() => {
          setAsking(false);
          onConfirm();
        }}
      >
        Yes
      </Button>
      <Button onClick={() => setAsking(false)}>No</Button>
    </span>
  );
}

/** Choosing a game and its settings. For the host and the lead. */
export function GamePicker() {
  const { state, library } = useRoom();
  const { act, problem } = useAction();
  const [chosen, setChosen] = useState<string | null>(null);
  const game = chosen === null ? undefined : findGame(library.games, chosen);
  const count = state.party.players.length;

  if (game) {
    const { min, max } = game.players;
    return (
      <section>
        <h2>{gameName(library.games, game.id)}</h2>
        <p>{game.summary}</p>
        {(count < min || count > max) && (
          <p role="status">
            Needs {playersIn(game.players)}; there {count === 1 ? 'is' : 'are'} {count}.
          </p>
        )}
        <SetupForm
          schema={game.config}
          last={state.party.settings?.[game.id]}
          onStart={(config) => void act({ type: 'startGame', game: game.id, config })}
        />
        {problem}
        <Button onClick={() => setChosen(null)}>Back to all games</Button>
      </section>
    );
  }
  return (
    <section>
      <h2>Choose a game</h2>
      {library.games.length === 0 && <p>No games are installed.</p>}
      <ul className="plain">
        {library.games.map(({ id, summary, minutes, players, display, icon }) => (
          <li key={id}>
            <button
              type="button"
              className="kp-choice wide game-card"
              onClick={() => setChosen(id)}
            >
              <span className="game-icon" aria-hidden="true">
                {icon ? <img src={icon} alt="" /> : gameName(library.games, id).charAt(0)}
              </span>
              <span>
                <strong>{gameName(library.games, id)}</strong>
                <br />
                {summary}
                <br />
                <small>
                  {playersIn(players)}, about {minutes} min
                  {display === 'required' && ', needs a shared screen'}
                </small>
              </span>
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

/** Pausing, timers and ending. For the host and the lead. */
export function GameControls({ game }: { game: RunningGame }) {
  const { act, problem } = useAction();
  const { frame, number } = game;
  const { step, paused, timers } = frame;
  if (frame.result) {
    return (
      <section className="controls" aria-label="Game controls">
        <Button look="main" onClick={() => void act({ type: 'endGame', number })}>
          Back to the lobby
        </Button>
        {problem}
      </section>
    );
  }
  return (
    <section className="controls" aria-label="Game controls">
      <Button
        look={paused ? 'main' : 'plain'}
        onClick={() => void act({ type: paused ? 'resume' : 'pause' })}
      >
        {paused ? 'Resume' : 'Pause'}
      </Button>
      {timers
        .filter(({ adjustable }) => adjustable)
        .map(({ id }) => (
          <span key={id} className="controls">
            <Button onClick={() => void act({ type: 'extendTimer', step, id, ms: 60_000 })}>
              Add a minute
            </Button>
            <Button disabled={paused} onClick={() => void act({ type: 'skipTimer', step, id })}>
              Skip the wait
            </Button>
          </span>
        ))}
      <Confirm
        label="End game"
        question="End the game without points?"
        onConfirm={() => void act({ type: 'endGame', number })}
      />
      {problem}
    </section>
  );
}

/** Everyone in the party, with their points: a row to manage each, or all standing together. */
export function PartyList({ manage = false }: { manage?: boolean }) {
  const { state } = useRoom();
  const { act, problem } = useAction();
  const { players } = state.party;
  const leaders = leadersOf(players);
  const ranked = players
    .toSorted((a, b) => b.points - a.points)
    .map((player) => ({ ...player, crowned: leaders.has(player.seat) }));
  if (players.length === 0) return <p>Nobody has joined yet.</p>;
  const standing = ({ lead, away, points }: (typeof players)[number]) =>
    `${lead ? 'Lead · ' : ''}${away ? 'Away · ' : ''}${points} ${points === 1 ? 'point' : 'points'}`;
  if (!manage) {
    const people = ranked.map((player) => ({
      ...player,
      faded: player.away,
      note: standing(player),
    }));
    return <Lineup label="Party" people={people} />;
  }
  return (
    <>
      <ul className="plain party" aria-label="Party">
        {ranked.map((player) => (
          <li key={player.seat}>
            <Character player={player} faded={player.away} />
            <span>{standing(player)}</span>
            <span className="controls">
              {player.code && <span>Code {player.code}</span>}
              {!player.lead && (
                <Button onClick={() => void act({ type: 'passLead', seat: player.seat })}>
                  Make lead
                </Button>
              )}
              <Confirm
                label="Remove"
                question={`Remove ${player.name}?`}
                onConfirm={() => void act({ type: 'removePlayer', seat: player.seat })}
              />
            </span>
          </li>
        ))}
      </ul>
      {problem}
    </>
  );
}

/** Wiping scores or players. Folded away, so that nobody presses these by accident. */
export function PartyCommands() {
  const { act, problem } = useAction();
  const [open, setOpen] = useState(false);
  const run = (type: 'resetScores' | 'newParty') => {
    setOpen(false);
    void act({ type });
  };
  return (
    <>
      <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)}>
        <summary>Party commands</summary>
        {/* Drawn only while open, so that a question left unanswered is gone next time. */}
        {open && (
          <div className="stack">
            <Confirm
              label="Reset scores"
              question="Set everyone’s points to zero?"
              onConfirm={() => run('resetScores')}
            />
            <Confirm
              label="New party"
              question="Remove every player and all points?"
              onConfirm={() => run('newParty')}
            />
          </div>
        )}
      </details>
      {problem}
    </>
  );
}

/** Snow over the kingdom, for as long as the host likes. */
export function WinterSwitch() {
  const { winter } = useRoom().state.party;
  const { act, problem } = useAction();
  return (
    <>
      <label className="check">
        <input
          type="checkbox"
          checked={winter}
          onChange={(event) => void act({ type: 'setWinter', on: event.target.checked })}
        />
        Winter in the lobby
      </label>
      {problem}
    </>
  );
}

/** What the last game paid. */
export function Awards({ game }: { game: RunningGame }) {
  const { awarded, players } = game;
  const leaders = leadersOf(useRoom().state.party.players);
  if (!awarded) return null;
  const rows = players
    .filter(({ seat }) => seat in awarded)
    .toSorted((a, b) => awarded[b.seat]! - awarded[a.seat]!);
  return (
    <section>
      <h2>Party points won</h2>
      <ul className="plain party" aria-label="Party points won">
        {rows.map((player) => (
          <li key={player.seat}>
            <Character player={{ ...player, crowned: leaders.has(player.seat) }} />
            <span>+{awarded[player.seat]}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function PartyNotice() {
  const { state, library } = useRoom();
  const { notice } = state.party;
  if (!notice) return null;
  const name = gameName(library.games, notice.game);
  return (
    <p role="status" className="notice">
      {notice.kind === 'game-failed'
        ? `${name} ran into a problem and was ended. Nobody won points.`
        : `${name} could not continue after the restart. The party and its points are safe.`}
    </p>
  );
}
