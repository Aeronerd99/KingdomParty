import { defineClient, useGame } from '@kingdom-party/sdk/client';
import { ChooseOption, Countdown, Prompt, Reveal, Scoreboard } from '@kingdom-party/ui';
import type game from './index.ts';
import type { View } from './index.ts';

function Player() {
  const { view, viewer, send } = useGame<typeof game>();
  if (view.phase === 'reveal') return <Result view={view} />;
  const numbers = Array.from({ length: view.highest }, (_, i) => i + 1);
  return (
    <>
      <Prompt title="Pick a number">
        <p>The lowest number that nobody else picks wins.</p>
      </Prompt>
      <Countdown />
      {viewer.kind === 'player' && (
        <ChooseOption
          label="Numbers"
          options={numbers}
          chosen={view.yourPick}
          onChoose={(number) => void send('pick', number)}
        />
      )}
      <Progress view={view} />
    </>
  );
}

function Display() {
  const { view } = useGame<typeof game>();
  if (view.phase === 'reveal') return <Result view={view} />;
  return (
    <>
      <Prompt title={`Pick a number from 1 to ${view.highest}`}>
        <p>The lowest number that nobody else picks wins.</p>
      </Prompt>
      <Countdown />
      <Progress view={view} />
    </>
  );
}

function Progress({ view }: { view: Extract<View, { phase: 'pick' }> }) {
  return (
    <p>
      {view.picked} of {view.players} have picked
    </p>
  );
}

function Result({ view }: { view: Extract<View, { phase: 'reveal' }> }) {
  const { players } = useGame();
  const winner = players.find((player) => player.seat === view.winner);
  return (
    <Reveal title={winner ? `${winner.name} wins!` : 'Nobody wins'}>
      <Scoreboard
        title="Picks"
        rows={view.picks.map(({ seat, pick }) => ({ seat, score: pick ?? 'No pick' }))}
      />
    </Reveal>
  );
}

export default defineClient({ Player, Display });
