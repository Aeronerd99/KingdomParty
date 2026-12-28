// The screens. They draw what view() returned and send moves.
import { defineClient, useGame } from '@kingdom-party/sdk/client';
import { ChooseOption, Countdown, PlayerName, Prompt, Reveal } from '@kingdom-party/ui';
import type game from './index.ts';
import type { View } from './index.ts';

const LABELS = { sun: 'Sun', moon: 'Moon' };

function Player() {
  const { view, viewer, send } = useGame<typeof game>();
  if (view.phase === 'reveal') return <Result view={view} />;
  return (
    <>
      <Prompt title="Pick a side" />
      <Countdown />
      {viewer.kind === 'player' && (
        <ChooseOption
          options={[
            { value: 'sun', label: LABELS.sun },
            { value: 'moon', label: LABELS.moon },
          ]}
          chosen={view.yourPick}
          onChoose={(side) => void send('pick', side)}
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
      <Prompt title="Pick a side on your phone" />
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
  return (
    <Reveal title={view.winner ? `${LABELS[view.winner]} wins!` : 'Nobody wins'}>
      {(['sun', 'moon'] as const).map((side) => (
        <div key={side}>
          <h3>{LABELS[side]}</h3>
          {view.sides[side].map((seat) => (
            <div key={seat}>
              <PlayerName seat={seat} />
            </div>
          ))}
        </div>
      ))}
    </Reveal>
  );
}

export default defineClient({ Player, Display });
