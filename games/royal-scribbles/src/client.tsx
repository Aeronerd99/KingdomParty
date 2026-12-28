import { defineClient, useGame } from '@kingdom-party/sdk/client';
import {
  ChooseOption,
  Countdown,
  Lineup,
  PlayerName,
  Prompt,
  Reveal,
  Scoreboard,
  TextEntry,
} from '@kingdom-party/ui';
import { useState, type ReactNode } from 'react';
import { Finished, Live, Pad } from './canvas.tsx';
import { COLORS, type Line } from './drawing.ts';
import type game from './index.ts';
import type { View } from './index.ts';

type During<Phase extends View['phase']> = Extract<View, { phase: Phase }>;

function useName(seat: string): string {
  const { players } = useGame<typeof game>();
  return players.find((player) => player.seat === seat)?.name ?? 'Someone';
}

function Player() {
  const { view, me, viewer, step } = useGame<typeof game>();
  if (viewer.kind !== 'player') return <Display />;
  const drawing = me?.seat === view.artist;
  if (view.phase === 'choose' && drawing) return <Choose choices={view.choices ?? []} />;
  if (view.phase === 'draw') {
    return drawing ? <Draw key={step} view={view} /> : <Guess key={step} view={view} />;
  }
  return <Display />;
}

function Display() {
  const { viewer } = useGame<typeof game>();
  return (
    <>
      <Easel />
      {viewer.kind === 'public' && <Crowd />}
    </>
  );
}

function Crowd() {
  const { view, players } = useGame<typeof game>();
  const best = view.phase === 'over' ? Math.max(1, ...view.scores.map(({ points }) => points)) : 0;
  const people = players.map((player) => {
    const { seat } = player;
    if (view.phase === 'over') {
      const won = (view.scores.find((each) => each.seat === seat)?.points ?? 0) >= best;
      return {
        ...player,
        pose: won ? ('cheer' as const) : ('idle' as const),
        note: won && 'Winner',
      };
    }
    if (seat === view.artist) return { ...player, pose: 'act' as const, note: 'Artist' };
    const solved = view.phase !== 'choose' && view.solved.includes(seat);
    return solved ? { ...player, pose: 'cheer' as const, note: '✓ Got it' } : player;
  });
  return <Lineup label="Everyone" people={people} />;
}

/** The drawing with the words beside it, or below it where there is no room. */
function Beside({ drawing, children }: { drawing: ReactNode; children: ReactNode }) {
  return (
    <div style={{ display: 'flex', flexWrap: 'wrap', gap: '0 1.5rem' }}>
      <div style={{ flex: '0 1 58vh', minWidth: 'min(100%, 16rem)' }}>{drawing}</div>
      <div style={{ flex: '1 1 14rem' }}>{children}</div>
    </div>
  );
}

function Easel() {
  const { view, step } = useGame<typeof game>();
  const name = useName(view.artist);
  switch (view.phase) {
    case 'choose':
      return (
        <>
          <Prompt title={`${name} is choosing what to draw`}>
            <p>
              Drawing {view.turn} of {view.turn + view.turnsLeft}. Everyone else guesses on their
              phone. The first to get it wins the most points.
            </p>
          </Prompt>
          <Countdown />
        </>
      );
    case 'draw':
      return (
        <Beside drawing={<Live key={step} />}>
          <Prompt title={`What is ${name} drawing?`}>
            <Blanks lengths={view.lengths} />
          </Prompt>
          <Countdown />
          <Guesses view={view} />
        </Beside>
      );
    case 'reveal':
      return <Shown view={view} />;
    case 'over':
      return <Ending view={view} />;
  }
}

/** One line for each letter. */
function Blanks({ lengths }: { lengths: number[] }) {
  return (
    <p>
      <span aria-hidden="true" style={{ fontSize: '1.5rem', fontWeight: 'bold' }}>
        {lengths.map((length, i) => (
          <span key={i} style={{ marginRight: '1.5rem', whiteSpace: 'nowrap' }}>
            {Array.from({ length }, () => '_').join(' ')}
          </span>
        ))}
      </span>
      ({lengths.join(' + ')} letters)
    </p>
  );
}

// --- The artist ---

function Choose({ choices }: { choices: string[] }) {
  const { send, paused } = useGame<typeof game>();
  return (
    <>
      <Prompt title="Your turn to draw!">
        <p>Choose a word. Keep it secret, and use no letters or numbers in your drawing.</p>
      </Prompt>
      <Countdown />
      <ChooseOption
        label="Words"
        options={choices.map((label, value) => ({ value, label }))}
        disabled={paused}
        onChoose={(choice) => void send('pick', choice)}
      />
    </>
  );
}

const PEN_NAMES: { value: Line['pen']; label: string }[] = [
  { value: 'thin', label: 'Thin' },
  { value: 'thick', label: 'Thick' },
  { value: 'eraser', label: 'Eraser' },
];
const COLOR_NAMES: Record<Line['color'], string> = {
  ink: 'Black',
  crimson: 'Red',
  gold: 'Gold',
  forest: 'Green',
  night: 'Blue',
  stone: 'Brown',
};

function Draw({ view }: { view: During<'draw'> }) {
  const { paused } = useGame<typeof game>();
  const [color, setColor] = useState<Line['color']>('ink');
  const [pen, setPen] = useState<Line['pen']>('thin');
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>Draw: {view.word}</h2>
        <Countdown />
      </div>
      <Pad color={color} pen={pen} disabled={paused} />
      <ChooseOption compact label="Pen" options={PEN_NAMES} chosen={pen} onChoose={setPen} />
      <div role="group" aria-label="Color" style={{ display: 'flex', gap: '0.5rem' }}>
        {COLORS.map((each) => (
          <button
            key={each}
            type="button"
            aria-label={COLOR_NAMES[each]}
            aria-pressed={each === color}
            style={{
              flex: 1,
              height: '3rem',
              border: '2px solid var(--ink)',
              background: `var(--${each})`,
              color: each === 'gold' ? 'var(--ink)' : 'var(--parchment)',
              fontSize: '1.5rem',
              touchAction: 'manipulation',
            }}
            onClick={() => {
              setColor(each);
              // Choosing a color means wanting to use it.
              if (pen === 'eraser') setPen('thin');
            }}
          >
            {each === color && '✓'}
          </button>
        ))}
      </div>
      <Guesses view={view} />
    </>
  );
}

// --- Everyone else ---

function Guess({ view }: { view: During<'draw'> }) {
  const { send, paused } = useGame<typeof game>();
  const name = useName(view.artist);
  return (
    <>
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
        <h2 style={{ margin: 0 }}>What is {name} drawing?</h2>
        <Countdown />
      </div>
      {view.word === null && <Blanks lengths={view.lengths} />}
      <Live />
      {/* Below the drawing, so that a phone's keyboard does not cover it. */}
      {view.word === null ? (
        <TextEntry
          label="Your guess"
          maxLength={40}
          submitLabel="Guess"
          clearAfter
          disabled={paused}
          onSubmit={(text) => void send('guess', text)}
        />
      ) : (
        <p role="status">
          <strong>You got it: {view.word}!</strong> Do not give it away.
        </p>
      )}
      <Guesses view={view} />
    </>
  );
}

function Guesses({ view }: { view: During<'draw'> }) {
  const { solved, guesses, guessers } = view;
  return (
    <section aria-label="Guesses">
      <p>
        {solved.length} of {guessers} have guessed it
      </p>
      <Solvers seats={solved} />
      <ul aria-label="Wrong guesses" style={{ listStyle: 'none', margin: 0, padding: 0 }}>
        {guesses.toReversed().map(({ seat, text }, i) => (
          <li key={guesses.length - i} style={row}>
            <PlayerName seat={seat} /> “{text}”
          </li>
        ))}
      </ul>
    </section>
  );
}

const Solvers = ({ seats }: { seats: string[] }) => (
  <div style={row}>
    {seats.map((seat) => (
      <span key={seat}>
        ✓ <PlayerName seat={seat} />
      </span>
    ))}
  </div>
);

// --- Afterwards ---

function Shown({ view }: { view: During<'reveal'> }) {
  const name = useName(view.artist);
  const gained = new Map(view.gains.map(({ seat, points }) => [seat, points]));
  return (
    <Beside drawing={<Finished lines={view.drawing} />}>
      <Reveal title={`It was: ${view.word}`}>
        <p>
          Drawn by {name}. {view.solved.length === 0 ? 'Nobody guessed it.' : 'Guessed by:'}
        </p>
        <Solvers seats={view.solved} />
      </Reveal>
      <Scoreboard
        rows={view.scores.map(({ seat, points }) => ({
          seat,
          score: `${points} (+${gained.get(seat) ?? 0})`,
        }))}
      />
    </Beside>
  );
}

function Ending({ view }: { view: During<'over'> }) {
  const { players } = useGame<typeof game>();
  const best = view.scores[0]?.points ?? 0;
  const winners = view.scores
    .filter(({ points }) => points === best && best > 0)
    .map(({ seat }) => players.find((player) => player.seat === seat)?.name ?? 'Someone');
  const title =
    winners.length === 0
      ? 'Nobody scored'
      : `${winners.join(' and ')} ${winners.length === 1 ? 'wins' : 'win'}!`;
  return (
    <Reveal title={title}>
      <Scoreboard
        title="Final scores"
        rows={view.scores.map(({ seat, points }) => ({ seat, score: points }))}
      />
      <p>
        3 points for guessing first, 2 for second and 1 after that. The artist gets 1 for everyone
        who guesses it.
      </p>
    </Reveal>
  );
}

const row = {
  display: 'flex',
  flexWrap: 'wrap',
  alignItems: 'center',
  gap: '0.25rem 0.75rem',
  margin: '0.25rem 0',
} as const;

export default defineClient({ Player, Display });
