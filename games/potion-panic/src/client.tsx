import { defineClient, useGame } from '@kingdom-party/sdk/client';
import {
  Button,
  ChooseOption,
  Countdown,
  Lineup,
  Meter,
  Prompt,
  Reveal,
  Scoreboard,
  type Pose,
} from '@kingdom-party/ui';
import type game from './index.ts';
import type { News, View } from './index.ts';

type During<Phase extends View['phase']> = Extract<View, { phase: Phase }>;

function Player() {
  const { view, viewer } = useGame<typeof game>();
  if (viewer.kind !== 'player' || view.phase === 'over') return <Display />;
  return (
    <>
      {view.phase === 'ready' ? <Ready view={view} /> : <MyOrder view={view} />}
      <Shelf view={view} />
      {view.phase === 'brew' && <Cauldron view={view} />}
    </>
  );
}

function Display() {
  const { viewer } = useGame<typeof game>();
  return (
    <>
      <Laboratory />
      {viewer.kind === 'public' && <Brewers />}
    </>
  );
}

/** Everyone shares one fate, so they cheer and sulk together. */
function Brewers() {
  const { view, players } = useGame<typeof game>();
  const mood: Record<View['phase'], () => Pose> = {
    ready: () => {
      const { last } = view as During<'ready'>;
      return last === 'brewed' ? 'cheer' : last === 'boiled' ? 'sad' : 'idle';
    },
    brew: () => 'idle',
    over: () => ((view as During<'over'>).won ? 'cheer' : 'sad'),
  };
  const pose = mood[view.phase]();
  return <Lineup label="The brewers" people={players.map((player) => ({ ...player, pose }))} />;
}

function Laboratory() {
  const { view } = useGame<typeof game>();
  switch (view.phase) {
    case 'ready':
      return <Ready view={view} />;
    case 'brew':
      return (
        <>
          <Prompt title={view.name}>
            <p>
              Potion {view.potion} of {view.potions}. Shout your order, and listen for yours!
            </p>
          </Prompt>
          <Cauldron view={view} />
        </>
      );
    case 'over':
      return <Ending view={view} />;
  }
}

const cauldronsLeft = (count: number) => `${count} ${count === 1 ? 'cauldron' : 'cauldrons'} left`;

function Ready({ view }: { view: During<'ready'> }) {
  const { last, potion, potions, name, cauldrons } = view;
  return (
    <>
      <Prompt title={`Potion ${potion} of ${potions}: ${name}`}>
        {last === 'none' && (
          <p>
            Your phone shows an order, but usually somebody else has what it needs. Shout it out!
            When you hear something that is on your shelf, tap it. Tapping what nobody asked for
            sets the potion back.
          </p>
        )}
        {last === 'brewed' && <p>Well brewed! The next one is faster.</p>}
        {last === 'boiled' && (
          <p>
            <strong>It boiled over!</strong> Try again.
          </p>
        )}
        <p>{cauldronsLeft(cauldrons)}. New shelves for everyone:</p>
      </Prompt>
      <Countdown />
    </>
  );
}

/** Fixed heights keep the shelf from moving under a finger. */
function MyOrder({ view: { order } }: { view: During<'brew'> }) {
  return (
    <section aria-label="Your order" style={{ height: '8.5rem', overflow: 'hidden' }}>
      <p style={{ margin: 0 }}>Shout this:</p>
      <h2 style={{ margin: 0, fontSize: '1.75rem', lineHeight: 1.15 }}>{order?.text ?? '…'}</h2>
      {order && <Countdown id={order.timer} />}
    </section>
  );
}

function Shelf({ view }: { view: During<'ready' | 'brew'> }) {
  const { send, paused } = useGame<typeof game>();
  const disabled = view.phase !== 'brew' || paused;
  return (
    <section aria-label="Your shelf">
      {view.controls.map(({ id, name, value, choices }) => {
        const use = (chosen: number) => void send('use', { control: id, value: chosen });
        return (
          <div key={id} style={{ margin: '0.5rem 0' }}>
            {name === null ? (
              <div style={{ display: 'grid' }}>
                <Button disabled={disabled} onClick={() => use(value)}>
                  {choices[0]?.label}
                </Button>
              </div>
            ) : (
              <>
                <div>The {name}</div>
                <ChooseOption
                  compact
                  label={name}
                  options={choices}
                  chosen={value}
                  disabled={disabled}
                  onChoose={use}
                />
              </>
            )}
          </div>
        );
      })}
    </section>
  );
}

function Cauldron({ view }: { view: During<'brew'> }) {
  const { done, goal, mishaps, allowed, cauldrons, news } = view;
  return (
    <section aria-label="The cauldron">
      <Latest news={news} />
      <Meter label="Brewed" value={done} max={goal} />
      <Meter label="Mishaps before it boils over" value={mishaps} max={allowed} look="danger" />
      <p>{cauldronsLeft(cauldrons)}</p>
    </section>
  );
}

function Latest({ news }: { news: News | null }) {
  const { players } = useGame<typeof game>();
  const name = players.find(({ seat }) => seat === news?.by)?.name ?? 'Someone';
  const line =
    news &&
    {
      done: `✓ ${news.text} (${name})`,
      missed: `✗ Too late: ${news.text} (${name}’s order)`,
      stray: `✗ Nobody asked for that: ${news.text} (${name})`,
    }[news.kind];
  return (
    <p role="status" style={{ minHeight: '2.8em' }}>
      {line}
    </p>
  );
}

function Ending({ view }: { view: During<'over'> }) {
  const { won, brewed, potions, name, helped } = view;
  return (
    <Reveal title={won ? 'Master brewers!' : 'The last cauldron boiled over!'}>
      <p>
        {won
          ? `All ${brewed} brewed, and the laboratory is still standing.`
          : `You brewed ${brewed} of ${potions}. ${name} was too much.`}
      </p>
      <Scoreboard
        title="Orders carried out"
        rows={helped.map(({ seat, orders }) => ({ seat, score: orders }))}
      />
    </Reveal>
  );
}

export default defineClient({ Player, Display });
